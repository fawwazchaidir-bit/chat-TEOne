"use client";
/**
 * Label dan data pipeline di dalam chat (Tahap 5). Semua keputusan izin ada di SERVER; `can` dari server hanya menentukan tombol yang ditampilkan.
 * Label adalah data INTERNAL TE One — tidak tersinkron ke WhatsApp Business App maupun Halo AI (ditulis jelas di panel).
 */
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Badge } from "./ui";
import { Feedback, describeError, useAction, useApi } from "./client";

export type LabelChipData = { id: string; name: string; color: string; archived: boolean };
const hex = (c: string) => (/^#[0-9a-fA-F]{6}$/.test(c) ? c : "#64748b");
/** Teks hitam/putih yang terbaca di atas warna label (kecerahan YIQ). */
const ink = (c: string) => { const h = hex(c); const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number]; return (r * 299 + g * 587 + b * 114) / 1000 >= 150 ? "#111827" : "#ffffff"; };

export function LabelChip({ l, onRemove, auto }: { l: LabelChipData; onRemove?: () => void; auto?: boolean }) {
  return (
    <span className="label-chip" style={{ background: hex(l.color), color: ink(l.color), opacity: l.archived ? 0.6 : 1 }} title={l.archived ? "Label diarsipkan" : l.name}>
      {l.name}{auto ? " · otomatis" : ""}{l.archived ? " (arsip)" : ""}
      {onRemove && <button type="button" className="label-x" aria-label={`Hapus label ${l.name}`} onClick={onRemove} style={{ color: ink(l.color) }}>×</button>}
    </span>
  );
}

export function LabelChips({ labels }: { labels?: LabelChipData[] }) {
  if (!labels?.length) return null;
  return <div className="label-chips" aria-label="Label">{labels.map((l) => <LabelChip key={l.id} l={l} />)}</div>;
}

type ChatLabel = LabelChipData & { origin: "manual" | "otomatis"; appliedAt: string };
type Hist = { id: number; action: string; origin: string; label: string; actor: string; ruleName: string | null; ruleVersion: number | null; at: string };
const when = (iso: string) => new Date(iso).toLocaleString("id-ID", { timeZone: "Asia/Jakarta", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

export function ChatLabelsPanel({ conversationId, canView, canApply, onChanged }: { conversationId: string; canView: boolean; canApply: boolean; onChanged: () => void }) {
  const api = useApi();
  const a = useAction();
  const [items, setItems] = useState<ChatLabel[] | null>(null);
  const [all, setAll] = useState<{ id: string; name: string }[]>([]);
  const [pick, setPick] = useState("");
  const [hist, setHist] = useState<Hist[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(async () => {
    if (!canView) { setItems([]); return; }
    const r = await api<{ items: ChatLabel[] }>("GET", `/api/v1/conversations/${conversationId}/labels`);
    if (r.ok) { setItems(r.data.items); setErr(null); } else setErr(describeError(r.error));
    if (canApply) { const l = await api<{ items: { id: string; name: string }[] }>("GET", "/api/v1/labels"); if (l.ok) setAll(l.data.items); }
  }, [api, conversationId, canView, canApply]);
  useEffect(() => { void load(); }, [load]);
  if (!canView) return null;
  const free = all.filter((l) => !(items ?? []).some((i) => i.id === l.id));
  const add = async (e: FormEvent) => { e.preventDefault(); if (!pick) return; const r = await a.run("POST", `/api/v1/conversations/${conversationId}/labels`, { labelId: pick }, { refresh: false }); if (r.ok) { setPick(""); await load(); onChanged(); } };
  const remove = async (id: string) => { const r = await a.run("DELETE", `/api/v1/conversations/${conversationId}/labels/${id}`, undefined, { refresh: false }); if (r.ok) { await load(); onChanged(); } };
  const showHist = async () => { if (hist) { setHist(null); return; } const r = await api<{ items: Hist[] }>("GET", `/api/v1/conversations/${conversationId}/label-history`); if (r.ok) setHist(r.data.items); };
  return (
    <section aria-label="Label chat">
      <h3 style={{ marginTop: "1rem" }}>Label</h3>
      <p className="small muted" style={{ margin: ".1rem 0" }}>Label ini hanya ada di TE One (tidak dikirim ke WhatsApp Business App maupun Halo AI) dan hanya berlaku untuk chat di channel ini.</p>
      {err && <p className="small" role="alert" style={{ color: "var(--bad)" }}>{err}</p>}
      <div className="label-chips">
        {items === null && <span className="small muted">Memuat…</span>}
        {items?.length === 0 && <span className="small muted">Belum ada label.</span>}
        {items?.map((l) => <LabelChip key={l.id} l={l} auto={l.origin === "otomatis"} onRemove={canApply ? () => void remove(l.id) : undefined} />)}
      </div>
      {canApply && (
        <form onSubmit={add} className="row" style={{ marginTop: ".4rem" }} aria-label="Tambah label">
          <div><label htmlFor="cl-pick" className="sr">Pilih label</label>
            <select id="cl-pick" value={pick} onChange={(e) => setPick(e.target.value)}><option value="">— pilih label —</option>{free.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></div>
          <div className="auto"><button type="submit" disabled={a.pending || !pick}>Pasang</button></div>
        </form>
      )}
      <Feedback error={a.error} ok={null} />
      <button type="button" className="link small" onClick={() => void showHist()}>{hist ? "Sembunyikan riwayat label" : "Lihat riwayat label"}</button>
      {hist && (
        <ul className="small" style={{ margin: ".2rem 0 0 1rem", padding: 0 }}>
          {hist.length === 0 && <li className="muted">Belum ada riwayat.</li>}
          {hist.map((h) => <li key={h.id}>{h.action === "tambah" ? "Dipasang" : "Dihapus"}: <strong>{h.label}</strong> · {h.origin === "otomatis" ? `otomatis${h.ruleName ? ` (aturan "${h.ruleName}" v${h.ruleVersion})` : ""}` : `manual oleh ${h.actor}`} <span className="muted">{when(h.at)}</span></li>)}
        </ul>
      )}
    </section>
  );
}

type PItem = { id: string; title: string; pipelineName: string; statusName: string; statusCategory: string; assigneeName: string | null; priorityLabel: string; version: number; overdue: boolean; dueDate: string | null };
type PDef = { id: string; name: string; kind: string; statuses: { id: string; name: string; category: string }[] };

export function ChatPipelinePanel({ conversationId, canCreate }: { conversationId: string; canCreate: boolean }) {
  const api = useApi();
  const a = useAction();
  const [items, setItems] = useState<PItem[] | null>(null);
  const [defs, setDefs] = useState<PDef[]>([]);
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ pipelineId: "", title: "", priority: "tidak_ada" });
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(async () => {
    const r = await api<{ items: PItem[] }>("GET", `/api/v1/conversations/${conversationId}/pipeline-items`);
    if (r.ok) { setItems(r.data.items); setErr(null); } else { setItems([]); if (r.status !== 403 && r.status !== 404) setErr(describeError(r.error)); }
  }, [api, conversationId]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (open && defs.length === 0) void api<{ items: PDef[] }>("GET", "/api/v1/pipelines").then((r) => { if (r.ok) { setDefs(r.data.items); setF((x) => ({ ...x, pipelineId: x.pipelineId || (r.data.items[0]?.id ?? "") })); } }); }, [open, defs.length, api]);
  if ((items?.length ?? 0) === 0 && !canCreate && !err) return null;
  const create = async (e: FormEvent) => { e.preventDefault(); const r = await a.run("POST", `/api/v1/conversations/${conversationId}/pipeline-items`, f, { refresh: false, success: "Data pipeline dibuat." }); if (r.ok) { setOpen(false); setF({ ...f, title: "" }); await load(); } };
  return (
    <section aria-label="Data pipeline terkait chat">
      <h3 style={{ marginTop: "1rem" }}>Pipeline</h3>
      {err && <p className="small" role="alert" style={{ color: "var(--bad)" }}>{err}</p>}
      {items === null && <p className="small muted">Memuat…</p>}
      {items?.length === 0 && <p className="small muted" style={{ margin: ".1rem 0" }}>Belum ada data pipeline untuk chat ini.</p>}
      <ul className="small" style={{ margin: ".2rem 0", paddingLeft: "1rem" }}>
        {items?.map((i) => <li key={i.id}><a href={`/pipeline?item=${i.id}`}>{i.title}</a> · {i.pipelineName} · <Badge kind={i.statusCategory === "menang" ? "ok" : i.statusCategory === "gagal" ? "bad" : undefined}>{i.statusName}</Badge>{i.assigneeName ? ` · PIC: ${i.assigneeName}` : " · tanpa PIC"}{i.overdue ? <> <Badge kind="bad">Terlambat</Badge></> : null}</li>)}
      </ul>
      {canCreate && !open && <button type="button" className="secondary" onClick={() => setOpen(true)}>Buat data pipeline</button>}
      {open && (
        <form onSubmit={create} aria-label="Buat data pipeline dari chat" style={{ marginTop: ".4rem" }}>
          <p className="small muted" style={{ margin: ".1rem 0" }}>Chat dan channel terisi otomatis. Tulis judul tanpa menyalin data pelanggan.</p>
          <label htmlFor="cp-pl">Pipeline</label>
          <select id="cp-pl" value={f.pipelineId} required onChange={(e) => setF({ ...f, pipelineId: e.target.value })}>{defs.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
          {defs.length === 0 && <p className="small muted">Belum ada pipeline. Minta pengelola membuat pipeline di menu Pipeline → Definisi.</p>}
          <label htmlFor="cp-title">Judul</label>
          <input id="cp-title" value={f.title} maxLength={200} required onChange={(e) => setF({ ...f, title: e.target.value })} />
          <label htmlFor="cp-pr">Prioritas</label>
          <select id="cp-pr" value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })}><option value="tidak_ada">Tidak ada</option><option value="rendah">Rendah</option><option value="sedang">Sedang</option><option value="tinggi">Tinggi</option></select>
          <div style={{ marginTop: ".4rem" }}><button type="submit" disabled={a.pending || !f.pipelineId || !f.title.trim()}>Simpan</button> <button type="button" className="secondary" onClick={() => setOpen(false)}>Batal</button></div>
        </form>
      )}
      <Feedback error={a.error} ok={a.ok} />
    </section>
  );
}
