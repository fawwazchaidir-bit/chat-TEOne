"use client";
/**
 * Tabel pipeline (Tahap 5): filter, pencarian, pengurutan, halaman, pembuatan/ubah data, riwayat, dan PENANGANAN KONFLIK.
 * Izin diputuskan SERVER; `can` pada setiap data hanya menentukan tombol. Data tanpa chat ditandai jelas; bila chat terkait berada di channel yang tidak berizin,
 * hanya penanda "chat tidak dapat diakses" yang tampil (tanpa nama/ID/isi). Konflik: versi tidak cocok ⇒ perubahan TIDAK tersimpan dan versi terbaru ditampilkan.
 */
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Badge } from "./ui";
import { Feedback, Notice, describeError, useAction, useApi } from "./client";

export type Def = { id: string; name: string; kind: "umum" | "komplain"; statuses: { id: string; name: string; category: string; status: string }[]; failReasons: { id: string; name: string; status: string }[]; complaintCategories: { id: string; name: string; status: string }[] };
export type Item = {
  id: string; pipelineId: string; pipelineName: string; pipelineKind: "umum" | "komplain"; statusId: string; statusName: string; statusCategory: "terbuka" | "menang" | "gagal"; title: string; description: string | null;
  priority: string; priorityLabel: string; dueDate: string | null; dueTime: string | null; overdue: boolean; assigneeId: string | null; assigneeName: string | null; channelId: string | null; channelName: string | null;
  valueIdr: number | null; failReasonId: string | null; failReason: string | null; complaintCategoryId: string | null; complaintCategory: string | null; leadSource: "referral" | "tanpa_referral" | null;
  chat: { linked: boolean; accessible: boolean; conversationId: string | null; contactName: string | null }; version: number; createdAt: string; updatedAt: string; archivedAt: string | null; can: { update: boolean; archive: boolean };
};
type Page = { items: Item[]; total: number; page: number; perPage: number };
type Filters = { q: string; pipelineId: string; statusId: string; category: string; priority: string; assignee: string; due: string; channelId: string; archived: string; hasChat: string; sort: string; dir: string; page: number };
type Hist = { id: number; action: string; changes: Record<string, { from: unknown; to: unknown }>; version: number; actor: string; at: string };
type Form = { id: string; version: number; pipelineId: string; title: string; description: string; statusId: string; priority: string; dueDate: string; dueTime: string; assigneeId: string; valueIdr: string; failReasonId: string; complaintCategoryId: string; channelId: string };

const PRIORITIES: [string, string][] = [["tidak_ada", "Tidak ada"], ["rendah", "Rendah"], ["sedang", "Sedang"], ["tinggi", "Tinggi"]];
const rp = (n: number | null) => (n === null ? "—" : `Rp ${new Intl.NumberFormat("id-ID").format(n)}`);
/** Tanggal murni (YYYY-MM-DD) ditampilkan APA ADANYA tanpa konversi zona waktu (tanggal tanpa waktu tidak boleh berubah makna). */
const dateLabel = (d: string) => { const [y, m, dd] = d.split("-").map(Number) as [number, number, number]; return new Date(Date.UTC(y, m - 1, dd)).toLocaleDateString("id-ID", { timeZone: "UTC", day: "2-digit", month: "short", year: "numeric" }); };
const when = (iso: string) => new Date(iso).toLocaleString("id-ID", { timeZone: "Asia/Jakarta", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
const catKind = (c: string) => (c === "menang" ? "ok" : c === "gagal" ? "bad" : undefined) as "ok" | "bad" | undefined;
const blankFilters: Filters = { q: "", pipelineId: "", statusId: "", category: "", priority: "", assignee: "", due: "", channelId: "", archived: "tidak", hasChat: "", sort: "dibuat", dir: "desc", page: 1 };

export function PipelineTable({ defs, channels, users, canCreate, canCreateGlobal, createChannelIds, initialItemId }: { defs: Def[]; channels: { id: string; name: string }[]; users: { id: string; name: string }[]; canCreate: boolean; canCreateGlobal: boolean; createChannelIds: string[]; initialItemId?: string }) {
  const api = useApi();
  const [f, setF] = useState<Filters>(blankFilters);
  const [qDraft, setQDraft] = useState("");
  const [data, setData] = useState<Page | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [editor, setEditor] = useState<Form | null>(null);
  const [current, setCurrent] = useState<Item | null>(null);
  const query = useMemo(() => { const p = new URLSearchParams(); for (const [k, v] of Object.entries(f)) if (v !== "" && v !== 1 && !(k === "archived" && v === "tidak")) p.set(k, String(v)); if (f.page > 1) p.set("page", String(f.page)); return p.toString(); }, [f]);
  const load = useCallback(async () => {
    setLoading(true);
    const r = await api<Page>("GET", `/api/v1/pipeline-items${query ? `?${query}` : ""}`);
    setLoading(false);
    if (r.ok) { setData(r.data); setErr(null); } else setErr(describeError(r.error));
  }, [api, query]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { const t = setTimeout(() => setF((x) => (x.q === qDraft ? x : { ...x, q: qDraft, page: 1 })), 300); return () => clearTimeout(t); }, [qDraft]);
  const toForm = (i: Item): Form => ({ id: i.id, version: i.version, pipelineId: i.pipelineId, title: i.title, description: i.description ?? "", statusId: i.statusId, priority: i.priority, dueDate: i.dueDate ?? "", dueTime: i.dueTime ?? "", assigneeId: i.assigneeId ?? "", valueIdr: i.valueIdr === null ? "" : String(i.valueIdr), failReasonId: i.failReasonId ?? "", complaintCategoryId: i.complaintCategoryId ?? "", channelId: i.channelId ?? "" });
  const openItem = useCallback(async (id: string) => { const r = await api<{ item: Item }>("GET", `/api/v1/pipeline-items/${id}`); if (r.ok) { setCurrent(r.data.item); setEditor(toForm(r.data.item)); } else setErr(describeError(r.error)); }, [api]);
  useEffect(() => { if (initialItemId) void openItem(initialItemId); }, [initialItemId, openItem]);
  const set = <K extends keyof Filters>(k: K, v: Filters[K]) => setF((x) => ({ ...x, [k]: v, ...(k === "page" ? {} : { page: 1 }) }));
  const pages = data ? Math.max(1, Math.ceil(data.total / data.perPage)) : 1;
  const statusOptions = defs.filter((d) => !f.pipelineId || d.id === f.pipelineId).flatMap((d) => d.statuses.map((s) => ({ ...s, label: `${d.name} › ${s.name}` })));
  const startNew = () => { const d = defs[0]; setCurrent(null); setEditor({ id: "", version: 0, pipelineId: d?.id ?? "", title: "", description: "", statusId: "", priority: "tidak_ada", dueDate: "", dueTime: "", assigneeId: "", valueIdr: "", failReasonId: "", complaintCategoryId: "", channelId: canCreateGlobal ? "" : (createChannelIds[0] ?? "") }); };
  return (
    <>
      <div className="card">
        <div className="filters" role="search" aria-label="Filter pipeline">
          <div><label htmlFor="pf-q">Cari judul/deskripsi</label><input id="pf-q" value={qDraft} maxLength={100} onChange={(e) => setQDraft(e.target.value)} placeholder="Judul atau deskripsi data" /></div>
          <div><label htmlFor="pf-pl">Pipeline</label><select id="pf-pl" value={f.pipelineId} onChange={(e) => setF((x) => ({ ...x, pipelineId: e.target.value, statusId: "", page: 1 }))}><option value="">Semua</option>{defs.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></div>
          <div><label htmlFor="pf-st">Status</label><select id="pf-st" value={f.statusId} onChange={(e) => set("statusId", e.target.value)}><option value="">Semua</option>{statusOptions.map((s) => <option key={s.id} value={s.id}>{s.label}{s.status === "arsip" ? " (arsip)" : ""}</option>)}</select></div>
          <div><label htmlFor="pf-cat">Kategori status</label><select id="pf-cat" value={f.category} onChange={(e) => set("category", e.target.value)}><option value="">Semua</option><option value="terbuka">Terbuka</option><option value="menang">Menang</option><option value="gagal">Gagal</option></select></div>
          <div><label htmlFor="pf-pr">Prioritas</label><select id="pf-pr" value={f.priority} onChange={(e) => set("priority", e.target.value)}><option value="">Semua</option>{PRIORITIES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
          <div><label htmlFor="pf-pic">PIC</label><select id="pf-pic" value={f.assignee} onChange={(e) => set("assignee", e.target.value)}><option value="">Semua</option><option value="me">Saya</option><option value="none">Tanpa PIC</option>{users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></div>
          <div><label htmlFor="pf-due">Tenggat</label><select id="pf-due" value={f.due} onChange={(e) => set("due", e.target.value)}><option value="">Semua</option><option value="lewat">Terlambat</option><option value="hari_ini">Hari ini</option><option value="7_hari">7 hari ke depan</option><option value="kosong">Tanpa tenggat</option></select></div>
          <div><label htmlFor="pf-ch">Channel</label><select id="pf-ch" value={f.channelId} onChange={(e) => set("channelId", e.target.value)}><option value="">Semua</option>{channels.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
          <div><label htmlFor="pf-chat">Chat terkait</label><select id="pf-chat" value={f.hasChat} onChange={(e) => set("hasChat", e.target.value)}><option value="">Semua</option><option value="ya">Ada chat</option><option value="tidak">Tanpa chat</option></select></div>
          <div><label htmlFor="pf-ar">Arsip</label><select id="pf-ar" value={f.archived} onChange={(e) => set("archived", e.target.value)}><option value="tidak">Aktif saja</option><option value="ya">Hanya arsip</option><option value="semua">Semua</option></select></div>
          <div><label htmlFor="pf-so">Urutkan</label><select id="pf-so" value={f.sort} onChange={(e) => set("sort", e.target.value)}>{[["dibuat", "Tanggal dibuat"], ["diubah", "Terakhir diubah"], ["tenggat", "Tenggat"], ["prioritas", "Prioritas"], ["status", "Status"], ["judul", "Judul"], ["nilai", "Nilai"]].map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
          <div><label htmlFor="pf-di">Arah</label><select id="pf-di" value={f.dir} onChange={(e) => set("dir", e.target.value)}><option value="desc">Menurun</option><option value="asc">Menaik</option></select></div>
        </div>
        <div style={{ marginTop: ".6rem", display: "flex", gap: ".5rem", flexWrap: "wrap" }}>
          {canCreate && defs.length > 0 && <button type="button" onClick={startNew}>Buat data pipeline</button>}
          <button type="button" className="secondary" onClick={() => { setF(blankFilters); setQDraft(""); }}>Atur ulang filter</button>
        </div>
        {canCreate && defs.length === 0 && <p className="small muted">Belum ada pipeline. Pengelola dapat membuatnya di <a href="/pipeline/definisi">Definisi pipeline</a>.</p>}
      </div>

      {editor && <Editor key={editor.id || "baru"} form={editor} current={current} defs={defs} channels={channels} users={users} canCreateGlobal={canCreateGlobal} createChannelIds={createChannelIds} onClose={() => { setEditor(null); setCurrent(null); }} onSaved={async (it) => { setCurrent(it); setEditor(toForm(it)); await load(); }} onReload={(it) => { setCurrent(it); setEditor(toForm(it)); void load(); }} />}

      <div className="card tablewrap">
        {err && <Notice kind="error">{err}</Notice>}
        <div className="small muted" aria-live="polite">{loading ? "Memuat…" : `${data?.total ?? 0} data · halaman ${f.page} dari ${pages}`}</div>
        <table>
          <thead><tr><th>Judul</th><th>Pipeline › status</th><th>Prioritas</th><th>Tenggat</th><th>PIC</th><th>Nilai</th><th>Channel</th><th>Chat</th></tr></thead>
          <tbody>
            {data?.items.length === 0 && <tr><td colSpan={8} className="muted">Tidak ada data yang cocok.</td></tr>}
            {data?.items.map((i) => (
              <tr key={i.id} style={i.archivedAt ? { opacity: 0.65 } : undefined}>
                <td><button type="button" className="link" onClick={() => void openItem(i.id)}>{i.title}</button>{i.archivedAt && <> <Badge kind="na">Arsip</Badge></>}</td>
                <td>{i.pipelineName} › <Badge kind={catKind(i.statusCategory)}>{i.statusName}</Badge>{i.failReason && <div className="small muted">Gagal: {i.failReason}</div>}{i.complaintCategory && <div className="small muted">Keluhan: {i.complaintCategory}</div>}</td>
                <td>{i.priorityLabel}</td>
                <td>{i.dueDate ? <span className={i.overdue ? "overdue" : undefined}>{dateLabel(i.dueDate)}{i.dueTime ? ` ${i.dueTime} WIB` : ""}{i.overdue ? " · terlambat" : ""}</span> : <span className="muted">Belum ada tenggat</span>}</td>
                <td>{i.assigneeName ?? <span className="muted">Tanpa PIC</span>}</td>
                <td>{rp(i.valueIdr)}</td>
                <td>{i.channelName ?? <span className="muted">Tanpa channel</span>}</td>
                <td className="small">{!i.chat.linked ? <Badge kind="na">Tanpa chat</Badge> : i.chat.accessible ? <a href={`/inbox?c=${i.chat.conversationId}`}>Buka chat</a> : <Badge kind="warn">Chat tidak dapat diakses</Badge>}{i.leadSource && <div className="muted">{i.leadSource === "referral" ? "Iklan (referral)" : "Tanpa referral"}</div>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div style={{ display: "flex", gap: ".5rem", alignItems: "center", marginTop: ".5rem" }}>
          <button type="button" className="secondary" disabled={f.page <= 1} onClick={() => set("page", f.page - 1)}>Sebelumnya</button>
          <span className="small">Halaman {f.page} / {pages}</span>
          <button type="button" className="secondary" disabled={f.page >= pages} onClick={() => set("page", f.page + 1)}>Berikutnya</button>
        </div>
      </div>
    </>
  );
}

function Editor({ form, current, defs, channels, users, canCreateGlobal, createChannelIds, onClose, onSaved, onReload }: { form: Form; current: Item | null; defs: Def[]; channels: { id: string; name: string }[]; users: { id: string; name: string }[]; canCreateGlobal: boolean; createChannelIds: string[]; onClose: () => void; onSaved: (i: Item) => Promise<void>; onReload: (i: Item) => void }) {
  const a = useAction();
  const api = useApi();
  const isNew = !form.id;
  const [f, setF] = useState(form);
  // Setelah simpan/muat ulang, server mengirim versi baru: formulir HARUS ikut (kalau tidak, simpan berikutnya memakai expectedVersion basi dan salah dianggap konflik).
  // Hanya bereaksi pada perubahan id/versi — parent yang me-render ulang (mis. daftar dimuat) tidak boleh menimpa ketikan pengguna.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { setF(form); }, [form.id, form.version]);
  const [conflict, setConflict] = useState<{ current: Item; updatedBy: string | null; updatedAt: string } | null>(null);
  const [hist, setHist] = useState<Hist[] | null>(null);
  const def = defs.find((d) => d.id === f.pipelineId);
  const status = def?.statuses.find((s) => s.id === f.statusId);
  const firstOpen = def?.statuses.find((s) => s.category === "terbuka" && s.status === "aktif");
  const cat = (isNew && !f.statusId ? firstOpen?.category : status?.category) ?? "terbuka";
  const canEdit = isNew || !!current?.can.update;
  const locked = !!current?.archivedAt;
  const body = (): Record<string, unknown> => ({
    title: f.title, description: f.description.trim() ? f.description : null, priority: f.priority, dueDate: f.dueDate || null, dueTime: f.dueDate && f.dueTime ? f.dueTime : null,
    assigneeId: f.assigneeId || null, valueIdr: f.valueIdr.trim() === "" ? null : Number(f.valueIdr), failReasonId: cat === "gagal" ? (f.failReasonId || null) : null,
    ...(def?.kind === "komplain" ? { complaintCategoryId: f.complaintCategoryId || null } : {}), ...(f.statusId ? { statusId: f.statusId } : {}),
  });
  const save = async (e: FormEvent) => {
    e.preventDefault(); setConflict(null);
    if (isNew) {
      const r = await a.run<{ item: Item }>("POST", "/api/v1/pipeline-items", { ...body(), pipelineId: f.pipelineId, channelId: f.channelId || null }, { refresh: false, success: "Data dibuat." });
      if (r.ok) await onSaved(r.data.item);
      return;
    }
    const r = await a.run<{ item: Item }>("PATCH", `/api/v1/pipeline-items/${f.id}`, { ...body(), expectedVersion: f.version }, { refresh: false, success: "Perubahan disimpan." });
    if (r.ok) await onSaved(r.data.item);
    else if (r.error.code === "VERSION_CONFLICT") { const d = r.error.details as { current?: Item; updatedBy?: string | null; updatedAt?: string } | undefined; if (d?.current) setConflict({ current: d.current, updatedBy: d.updatedBy ?? null, updatedAt: d.updatedAt ?? d.current.updatedAt }); }
  };
  const act = async (path: string, method: string, payload: Record<string, unknown>, ok: string) => { const r = await a.run<{ item: Item }>(method, path, payload, { refresh: false, success: ok }); if (r.ok) await onSaved(r.data.item); else if (r.error.code === "VERSION_CONFLICT") { const d = r.error.details as { current?: Item; updatedBy?: string | null; updatedAt?: string } | undefined; if (d?.current) setConflict({ current: d.current, updatedBy: d.updatedBy ?? null, updatedAt: d.current.updatedAt }); } };
  const showHist = async () => { if (hist) { setHist(null); return; } const r = await api<{ items: Hist[] }>("GET", `/api/v1/pipeline-items/${f.id}/history`); if (r.ok) setHist(r.data.items); };
  const chOptions = channels.filter((c) => canCreateGlobal || createChannelIds.includes(c.id));
  return (
    <form className="card drawer" onSubmit={save} aria-label={isNew ? "Buat data pipeline" : "Ubah data pipeline"}>
      <h2 style={{ marginTop: 0 }}>{isNew ? "Buat data pipeline" : `Data pipeline · v${f.version}`}{locked && <> <Badge kind="na">Diarsipkan</Badge></>}</h2>
      {conflict && (
        <Notice kind="warn">
          <strong>Konflik: data ini sudah diubah{conflict.updatedBy ? ` oleh ${conflict.updatedBy}` : ""} pada {when(conflict.updatedAt)}.</strong> Perubahan Anda <u>belum tersimpan</u>. Versi terbaru: status <em>{conflict.current.statusName}</em>, prioritas {conflict.current.priorityLabel}, PIC {conflict.current.assigneeName ?? "—"}, tenggat {conflict.current.dueDate ? dateLabel(conflict.current.dueDate) : "—"}, nilai {rp(conflict.current.valueIdr)} (v{conflict.current.version}).
          <div style={{ marginTop: ".4rem" }}><button type="button" onClick={() => { onReload(conflict.current); setConflict(null); }}>Muat versi terbaru</button> <span className="small muted">Setelah dimuat, ulangi perubahan Anda.</span></div>
        </Notice>
      )}
      <div className="row">
        <div><label htmlFor="pe-pl">Pipeline</label><select id="pe-pl" value={f.pipelineId} disabled={!isNew} onChange={(e) => setF({ ...f, pipelineId: e.target.value, statusId: "", failReasonId: "", complaintCategoryId: "" })}>{defs.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></div>
        <div><label htmlFor="pe-st">Status</label><select id="pe-st" value={f.statusId || (isNew ? firstOpen?.id ?? "" : "")} disabled={!canEdit || locked} onChange={(e) => setF({ ...f, statusId: e.target.value })}>{def?.statuses.filter((s) => s.status === "aktif" || s.id === f.statusId).map((s) => <option key={s.id} value={s.id}>{s.name} ({s.category})</option>)}</select></div>
        <div><label htmlFor="pe-pr">Prioritas</label><select id="pe-pr" value={f.priority} disabled={!canEdit || locked} onChange={(e) => setF({ ...f, priority: e.target.value })}>{PRIORITIES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
      </div>
      <label htmlFor="pe-title">Judul <span className="muted small">(wajib; jangan menyalin data pelanggan)</span></label>
      <input id="pe-title" value={f.title} maxLength={200} required disabled={!canEdit || locked} onChange={(e) => setF({ ...f, title: e.target.value })} />
      <label htmlFor="pe-desc">Deskripsi</label>
      <textarea id="pe-desc" rows={3} maxLength={4000} value={f.description} disabled={!canEdit || locked} onChange={(e) => setF({ ...f, description: e.target.value })} />
      <div className="row">
        <div><label htmlFor="pe-due">Tenggat (tanggal)</label><input id="pe-due" type="date" value={f.dueDate} disabled={!canEdit || locked} onChange={(e) => setF({ ...f, dueDate: e.target.value, dueTime: e.target.value ? f.dueTime : "" })} /></div>
        <div><label htmlFor="pe-time">Jam (opsional, WIB)</label><input id="pe-time" type="time" value={f.dueTime} disabled={!canEdit || locked || !f.dueDate} onChange={(e) => setF({ ...f, dueTime: e.target.value })} /></div>
        <div><label htmlFor="pe-pic">PIC</label><select id="pe-pic" value={f.assigneeId} disabled={!canEdit || locked} onChange={(e) => setF({ ...f, assigneeId: e.target.value })}><option value="">— tanpa PIC —</option>{users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></div>
        <div><label htmlFor="pe-val">Nilai (Rp)</label><input id="pe-val" inputMode="numeric" pattern="[0-9]*" value={f.valueIdr} disabled={!canEdit || locked} onChange={(e) => setF({ ...f, valueIdr: e.target.value.replace(/[^0-9]/g, "") })} /></div>
      </div>
      {!f.dueDate && <p className="small muted" style={{ margin: ".2rem 0" }}>Belum ada tenggat. Tidak ada pengingat otomatis pada tahap ini.</p>}
      {cat === "gagal" && (
        <div><label htmlFor="pe-fail">Alasan gagal <span className="small muted">(wajib untuk status berkategori Gagal)</span></label>
          <select id="pe-fail" value={f.failReasonId} required disabled={!canEdit || locked} onChange={(e) => setF({ ...f, failReasonId: e.target.value })}><option value="">— pilih alasan —</option>{def?.failReasons.filter((r) => r.status === "aktif" || r.id === f.failReasonId).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></div>
      )}
      {def?.kind === "komplain" && (
        <div><label htmlFor="pe-kk">Kategori keluhan <Badge kind="sample">ASUMSI D-23</Badge></label>
          <select id="pe-kk" value={f.complaintCategoryId} disabled={!canEdit || locked} onChange={(e) => setF({ ...f, complaintCategoryId: e.target.value })}><option value="">— belum dikategorikan —</option>{def.complaintCategories.filter((r) => r.status === "aktif" || r.id === f.complaintCategoryId).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></div>
      )}
      {isNew ? (
        <div><label htmlFor="pe-ch">Channel</label>
          <select id="pe-ch" value={f.channelId} onChange={(e) => setF({ ...f, channelId: e.target.value })}>{canCreateGlobal && <option value="">Tanpa channel (hanya terlihat oleh pemilik izin semua channel)</option>}{chOptions.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          <p className="small muted" style={{ margin: ".2rem 0" }}>Untuk mengaitkan chat, buat data dari tombol “Buat data pipeline” di dalam chat.</p></div>
      ) : current && (
        <div className="small" style={{ margin: ".4rem 0" }}>
          <strong>Chat terkait:</strong>{" "}
          {!current.chat.linked ? <Badge kind="na">Tanpa chat</Badge> : current.chat.accessible ? <><a href={`/inbox?c=${current.chat.conversationId}`}>Buka chat{current.chat.contactName ? ` (${current.chat.contactName})` : ""}</a>{current.can.update && !locked && <> · <button type="button" className="link" disabled={a.pending} onClick={() => void act(`/api/v1/pipeline-items/${f.id}/chat`, "PUT", { expectedVersion: f.version, conversationId: null }, "Chat dilepas dari data ini.")}>Lepas chat</button></>}</> : <Badge kind="warn">Terkait chat di channel yang tidak berizin untuk Anda</Badge>}
          {" · "}Channel: {current.channelName ?? "tanpa channel"}{current.leadSource ? ` · sumber lead: ${current.leadSource === "referral" ? "iklan (referral)" : "tanpa referral"}` : ""}
        </div>
      )}
      <Feedback error={conflict ? null : a.error} ok={a.ok} />
      <div style={{ display: "flex", gap: ".5rem", flexWrap: "wrap", marginTop: ".5rem" }}>
        {canEdit && !locked && <button type="submit" disabled={a.pending || !f.title.trim()}>{isNew ? "Buat" : "Simpan perubahan"}</button>}
        {!isNew && current?.can.archive && <button type="button" className="secondary" disabled={a.pending} onClick={() => void act(`/api/v1/pipeline-items/${f.id}/archive`, "POST", { expectedVersion: f.version, archived: !locked }, locked ? "Data dipulihkan dari arsip." : "Data diarsipkan.")}>{locked ? "Pulihkan dari arsip" : "Arsipkan"}</button>}
        {!isNew && <button type="button" className="secondary" onClick={() => void showHist()}>{hist ? "Sembunyikan riwayat" : "Riwayat"}</button>}
        <button type="button" className="secondary" onClick={onClose}>Tutup</button>
      </div>
      {!canEdit && <p className="small muted">Anda hanya dapat melihat data ini.</p>}
      {hist && (
        <ul className="small" style={{ margin: ".5rem 0 0 1rem", padding: 0 }}>
          {hist.map((h) => <li key={h.id}>v{h.version} · {h.action} · {h.actor} · {when(h.at)}{Object.keys(h.changes).length ? <span className="muted"> — {Object.entries(h.changes).map(([k, v]) => `${k}: ${fmt(v.from)} → ${fmt(v.to)}`).join("; ")}</span> : null}</li>)}
        </ul>
      )}
    </form>
  );
}

function fmt(v: unknown): string {
  if (v === null || v === undefined) return "—";
  if (typeof v === "object") { const o = v as { name?: string; date?: string | null; time?: string | null }; if ("name" in o && o.name) return o.name; if ("date" in o) return `${o.date ?? "—"}${o.time ? ` ${o.time}` : ""}`; return JSON.stringify(v); }
  return String(v);
}
