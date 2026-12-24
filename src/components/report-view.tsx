"use client";
/**
 * Laporan dasar (Tahap 5). Angka dihitung server dari data nyata dan mengikuti izin channel; tampilan ini hanya menampilkan.
 * Rincian eskalasi per ALASAN Belum tersedia (alasan sudah dicatat Tahap 4; laporan belum membacanya). Ekspor CSV: izin khusus, teraudit, tanpa isi chat.
 */
import { useState, type FormEvent } from "react";
import { Badge, NotAvailable } from "./ui";
import { Notice, describeError, useApi } from "./client";

type Dist = { count: number; medianSeconds: number | null; p90Seconds: number | null };
type Report = {
  period: { from: string; to: string }; channels: { id: string; name: string }[]; includesDataWithoutChannel: boolean;
  newConversations: { total: number; rows: { day: string; channelName: string; count: number }[] };
  firstResponse: { ai: Dist; admin: Dist; unanswered: number };
  escalations: { total: number; perTeam: { team: string; count: number }[]; perReason: { available: false; note: string }; toAdminReply: Dist & { answered: number } };
  leads: { total: number; perSource: { source: string; count: number }[] };
  pipeline: { rows: { pipeline: string; status: string; category: string; count: number; totalValueIdr: number }[]; totalItems: number; totalValueIdr: number };
  conversion: { source: string; total: number; won: number; lost: number; open: number; rate: number | null }[];
  topFailReasons: { pipeline: string; reason: string; count: number }[];
  complaints: { total: number; perCategory: { category: string; count: number }[]; open: number; resolved: number; closedWithoutResolution: number; resolutionTime: { count: number; medianSeconds: number | null; averageSeconds: number | null; p90Seconds: number | null } };
  definitions: Record<string, string>;
};
const dur = (s: number | null) => { if (s === null) return "—"; const t = Math.round(s); const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), d = t % 60; return h ? `${h} j ${m} mnt` : m ? `${m} mnt ${d} dtk` : `${d} dtk`; };
const rp = (n: number) => `Rp ${new Intl.NumberFormat("id-ID").format(n)}`;
const SRC: Record<string, string> = { referral: "Iklan (referral)", tanpa_referral: "Tanpa referral", tanpa_chat: "Tanpa chat" };
const Kpi = ({ l, v, sub }: { l: string; v: string | number; sub?: string }) => <div className="kpi"><div className="v">{v}</div><div className="l">{l}</div>{sub && <div className="small muted">{sub}</div>}</div>;

export function ReportView({ channels, from, to, exportDatasets }: { channels: { id: string; name: string }[]; from: string; to: string; exportDatasets: string[] }) {
  const api = useApi();
  const [p, setP] = useState({ from, to });
  const [sel, setSel] = useState<string[]>([]);
  const [r, setR] = useState<Report | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const qs = (extra = "") => `from=${p.from}&to=${p.to}${sel.length ? `&channelIds=${sel.join(",")}` : ""}${extra}`;
  const load = async (e?: FormEvent) => { e?.preventDefault(); setBusy(true); const x = await api<Report>("GET", `/api/v1/reports?${qs()}`); setBusy(false); if (x.ok) { setR(x.data); setErr(null); } else { setR(null); setErr(describeError(x.error)); } };
  const LBL: Record<string, string> = { pipeline: "Data pipeline", percakapan: "Percakapan (metadata)", ringkasan: "Ringkasan angka laporan" };
  return (
    <>
      <form className="card" onSubmit={load} aria-label="Periode dan channel laporan">
        <div className="row">
          <div><label htmlFor="rp-from">Dari (tanggal WIB)</label><input id="rp-from" type="date" value={p.from} required onChange={(e) => setP({ ...p, from: e.target.value })} /></div>
          <div><label htmlFor="rp-to">Sampai (tanggal WIB)</label><input id="rp-to" type="date" value={p.to} required onChange={(e) => setP({ ...p, to: e.target.value })} /></div>
        </div>
        <fieldset style={{ border: 0, padding: 0, margin: ".5rem 0" }}>
          <legend className="small muted">Channel (kosong = semua channel yang Anda berizin)</legend>
          {channels.map((c) => <label key={c.id} className="check" style={{ display: "inline-flex", marginRight: "1rem" }}><input type="checkbox" checked={sel.includes(c.id)} onChange={(e) => setSel(e.target.checked ? [...sel, c.id] : sel.filter((x) => x !== c.id))} /> {c.name}</label>)}
        </fieldset>
        <button type="submit" disabled={busy}>{busy ? "Memuat…" : "Tampilkan laporan"}</button>
        {exportDatasets.length > 0 && (
          <span style={{ marginLeft: ".75rem" }} className="small">Ekspor CSV (teraudit, tanpa isi chat):{" "}
            {exportDatasets.map((d) => <a key={d} className="btn secondary" style={{ marginLeft: ".3rem" }} href={`/api/v1/reports/export?dataset=${d}&${qs()}`}>{LBL[d] ?? d}</a>)}
          </span>
        )}
      </form>
      {err && <Notice kind="error">{err}</Notice>}
      {!r && !err && <p className="muted">Pilih periode lalu tekan “Tampilkan laporan”. Periode maksimal 366 hari; waktu dalam zona Asia/Jakarta.</p>}
      {r && (
        <div aria-live="polite">
          <p className="small muted">Periode {r.period.from} s.d. {r.period.to} · channel: {r.channels.map((c) => c.name).join(", ") || "— (tidak ada channel yang berizin)"}{r.includesDataWithoutChannel ? " · termasuk data tanpa channel" : ""}</p>
          <div className="kpis">
            <Kpi l="Percakapan baru" v={r.newConversations.total} />
            <Kpi l="Respons pertama — admin (median / p90)" v={dur(r.firstResponse.admin.medianSeconds)} sub={`p90 ${dur(r.firstResponse.admin.p90Seconds)} · ${r.firstResponse.admin.count} percakapan`} />
            <Kpi l="Respons pertama — AI (median / p90)" v={dur(r.firstResponse.ai.medianSeconds)} sub={`p90 ${dur(r.firstResponse.ai.p90Seconds)} · ${r.firstResponse.ai.count} percakapan`} />
            <Kpi l="Belum dibalas" v={r.firstResponse.unanswered} />
            <Kpi l="Eskalasi" v={r.escalations.total} sub={`dibalas admin: ${r.escalations.toAdminReply.answered} · median ${dur(r.escalations.toAdminReply.medianSeconds)}`} />
            <Kpi l="Data pipeline dibuat" v={r.pipeline.totalItems} sub={`total nilai ${rp(r.pipeline.totalValueIdr)}`} />
            <Kpi l="Komplain" v={r.complaints.total} sub={`penyelesaian median ${dur(r.complaints.resolutionTime.medianSeconds)}`} />
          </div>
          <div className="grid">
            <div className="card tablewrap"><h3 style={{ marginTop: 0 }}>Percakapan baru per channel per hari</h3>
              <table><thead><tr><th>Tanggal</th><th>Channel</th><th>Jumlah</th></tr></thead><tbody>{r.newConversations.rows.length === 0 && <tr><td colSpan={3} className="muted">Tidak ada.</td></tr>}{r.newConversations.rows.map((x, i) => <tr key={i}><td>{x.day}</td><td>{x.channelName}</td><td>{x.count}</td></tr>)}</tbody></table></div>
            <div className="card tablewrap"><h3 style={{ marginTop: 0 }}>Lead per sumber</h3>
              <table><thead><tr><th>Sumber</th><th>Jumlah</th></tr></thead><tbody>{r.leads.perSource.length === 0 && <tr><td colSpan={2} className="muted">Tidak ada.</td></tr>}{r.leads.perSource.map((x) => <tr key={x.source}><td>{SRC[x.source] ?? x.source}</td><td>{x.count}</td></tr>)}</tbody></table></div>
            <div className="card tablewrap"><h3 style={{ marginTop: 0 }}>Eskalasi</h3>
              <table><thead><tr><th>Tim</th><th>Jumlah</th></tr></thead><tbody>{r.escalations.perTeam.length === 0 && <tr><td colSpan={2} className="muted">Tidak ada.</td></tr>}{r.escalations.perTeam.map((x) => <tr key={x.team}><td>{x.team}</td><td>{x.count}</td></tr>)}</tbody></table>
              <p className="small muted">Per alasan eskalasi: <NotAvailable stage={5} /> {r.escalations.perReason.note}</p></div>
          </div>
          <div className="card tablewrap"><h3 style={{ marginTop: 0 }}>Pipeline per status (data dibuat pada periode)</h3>
            <table><thead><tr><th>Pipeline</th><th>Status</th><th>Jumlah</th><th>Total nilai</th></tr></thead><tbody>{r.pipeline.rows.length === 0 && <tr><td colSpan={4} className="muted">Tidak ada.</td></tr>}{r.pipeline.rows.map((x, i) => <tr key={i}><td>{x.pipeline}</td><td><Badge kind={x.category === "menang" ? "ok" : x.category === "gagal" ? "bad" : undefined}>{x.status}</Badge></td><td>{x.count}</td><td>{rp(x.totalValueIdr)}</td></tr>)}</tbody></table></div>
          <div className="grid">
            <div className="card tablewrap"><h3 style={{ marginTop: 0 }}>Konversi Lead → Menang per sumber lead</h3>
              <table><thead><tr><th>Sumber</th><th>Total</th><th>Menang</th><th>Gagal</th><th>Terbuka</th><th>Konversi</th></tr></thead><tbody>{r.conversion.length === 0 && <tr><td colSpan={6} className="muted">Tidak ada.</td></tr>}{r.conversion.map((x) => <tr key={x.source}><td>{SRC[x.source] ?? x.source}</td><td>{x.total}</td><td>{x.won}</td><td>{x.lost}</td><td>{x.open}</td><td>{x.rate === null ? "—" : `${(x.rate * 100).toFixed(1)}%`}</td></tr>)}</tbody></table></div>
            <div className="card tablewrap"><h3 style={{ marginTop: 0 }}>Alasan gagal teratas</h3>
              <table><thead><tr><th>Pipeline</th><th>Alasan</th><th>Jumlah</th></tr></thead><tbody>{r.topFailReasons.length === 0 && <tr><td colSpan={3} className="muted">Tidak ada.</td></tr>}{r.topFailReasons.map((x, i) => <tr key={i}><td>{x.pipeline}</td><td>{x.reason}</td><td>{x.count}</td></tr>)}</tbody></table></div>
            <div className="card tablewrap"><h3 style={{ marginTop: 0 }}>Komplain <Badge kind="sample">kategori ASUMSI D-23</Badge></h3>
              <table><thead><tr><th>Kategori</th><th>Jumlah</th></tr></thead><tbody>{r.complaints.perCategory.length === 0 && <tr><td colSpan={2} className="muted">Tidak ada.</td></tr>}{r.complaints.perCategory.map((x) => <tr key={x.category}><td>{x.category}</td><td>{x.count}</td></tr>)}</tbody></table>
              <p className="small">Terbuka {r.complaints.open} · selesai {r.complaints.resolved} · ditutup tanpa penyelesaian {r.complaints.closedWithoutResolution}<br />Waktu penyelesaian ({r.complaints.resolutionTime.count} data): median {dur(r.complaints.resolutionTime.medianSeconds)} · rata-rata {dur(r.complaints.resolutionTime.averageSeconds)} · p90 {dur(r.complaints.resolutionTime.p90Seconds)}</p></div>
          </div>
          <details className="card"><summary>Definisi setiap metrik</summary>
            <dl className="small">{Object.entries(r.definitions).map(([k, v]) => <div key={k} style={{ marginTop: ".4rem" }}><dt><strong>{k.replace(/_/g, " ")}</strong></dt><dd style={{ margin: 0 }}>{v}</dd></div>)}</dl></details>
        </div>
      )}
    </>
  );
}
