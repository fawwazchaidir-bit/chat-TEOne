"use client";
import { useState, type ChangeEvent, type FormEvent } from "react";
import { ERROR_TEXT, MAX_FILE_BYTES, type ErrorCategory } from "@/modules/knowledge/limits";
import { Badge } from "./ui";
import { Feedback, Notice, useAction, useApi } from "./client";

type Item = {
  id: string; title: string; scope: "shared" | "agent"; ownerAgentName: string | null; kind: "teks" | "txt" | "pdf" | "docx"; status: string; isSample: boolean;
  publishedVersionNo: number | null; draftVersionNo: number | null; draftState: "diproses" | "gagal" | "siap" | null; draftError: ErrorCategory | null; allowedAgents: number;
};
type Agent = { id: string; name: string; status: string };
type Detail = {
  source: { id: string; title: string; scope: string; ownerAgentId: string | null; kind: string; status: string; isSample: boolean };
  versions: { id: string; versionNo: number; status: string; byteSize: number | null; errorCategory: ErrorCategory | null; changeNote: string | null; chars: number | null }[];
  draftText: string | null; publishedText: string | null; allowedAgentIds: string[];
};
type Saved = { id: string; ok: boolean; status: string | null; errorCategory: ErrorCategory | null };
type Hit = { sourceId: string; title: string; versionNo: number; excerpt: string; truncated: boolean };

const KIND: Record<string, string> = { teks: "Teks langsung", txt: "TXT", pdf: "PDF (berbasis teks)", docx: "DOCX" };
const STATUS: Record<string, { label: string; kind: "ok" | "warn" | "bad" | "na" }> = {
  draft: { label: "Draft", kind: "warn" }, diproses: { label: "Sedang diproses", kind: "warn" }, siap_ditinjau: { label: "Siap ditinjau", kind: "warn" },
  aktif: { label: "Aktif", kind: "ok" }, gagal: { label: "Gagal diproses", kind: "bad" }, diarsipkan: { label: "Diarsipkan", kind: "na" },
};
const ACCEPT: Record<string, string> = { txt: ".txt,text/plain", pdf: ".pdf,application/pdf", docx: ".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" };

/** Berkas → base64 tanpa menahan seluruh string biner di tumpukan (potongan 32 KB). */
async function toBase64(f: File): Promise<string> {
  const bytes = new Uint8Array(await f.arrayBuffer());
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function KnowledgeManager({ items, agents, canManage, canPublish }: { items: Item[]; agents: Agent[]; canManage: boolean; canPublish: boolean }) {
  const a = useAction();
  const api = useApi();
  const [nw, setNw] = useState({ title: "", scope: "shared", ownerAgentId: "", kind: "teks", text: "" });
  const [file, setFile] = useState<File | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [edit, setEdit] = useState({ title: "", text: "" });
  const [editFile, setEditFile] = useState<File | null>(null);
  const [access, setAccess] = useState<string[]>([]);
  const [probe, setProbe] = useState({ agentId: "", q: "" });
  const [hits, setHits] = useState<Hit[] | null>(null);

  const tooBig = (f: File | null) => (f && f.size > MAX_FILE_BYTES ? `Berkas ${(f.size / 1048576).toFixed(1)} MB melebihi batas ${MAX_FILE_BYTES / 1048576} MB.` : null);
  const open = async (id: string) => {
    const r = await api<Detail>("GET", `/api/v1/knowledge/${id}`);
    if (!r.ok) { a.setError(r.error.message); return; }
    setDetail(r.data); setAccess(r.data.allowedAgentIds); setEditFile(null);
    setEdit({ title: r.data.source.title, text: r.data.draftText ?? r.data.publishedText ?? "" });
  };
  const afterSave = (d: Saved, openId?: string) => {
    if (!d.ok) a.setError(`Berkas tidak dapat diproses: ${d.errorCategory ? ERROR_TEXT[d.errorCategory] : "galat"} Sumber disimpan berstatus "Gagal diproses".`);
    if (openId ?? d.id) void open(openId ?? d.id);
  };
  const create = async (e: FormEvent) => {
    e.preventDefault();
    const blocked = nw.kind !== "teks" ? tooBig(file) : null;
    if (blocked) { a.setError(blocked); return; }
    if (nw.kind !== "teks" && !file) { a.setError("Pilih berkas."); return; }
    const body = {
      title: nw.title, scope: nw.scope, ...(nw.scope === "agent" ? { ownerAgentId: nw.ownerAgentId } : {}), kind: nw.kind,
      ...(nw.kind === "teks" ? { text: nw.text } : { fileName: file!.name, fileBase64: await toBase64(file!) }),
    };
    await a.run<Saved>("POST", "/api/v1/knowledge", body, { success: "Sumber dibuat.", onOk: (d) => { setNw({ ...nw, title: "", text: "" }); setFile(null); afterSave(d); } });
  };
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    const kind = detail.source.kind;
    const body: Record<string, unknown> = { title: edit.title };
    if (kind === "teks") { if (edit.text !== (detail.draftText ?? detail.publishedText ?? "")) body.text = edit.text; }
    else if (editFile) { const big = tooBig(editFile); if (big) { a.setError(big); return; } body.fileName = editFile.name; body.fileBase64 = await toBase64(editFile); }
    if (edit.title === detail.source.title) delete body.title;
    if (Object.keys(body).length === 0) { a.setError("Tidak ada perubahan."); return; }
    await a.run<Saved>("PATCH", `/api/v1/knowledge/${detail.source.id}`, body, { success: "Perubahan disimpan sebagai draft.", onOk: (d) => afterSave(d, detail.source.id) });
  };
  const publish = async (it: { id: string; title: string }) => { await a.run("POST", `/api/v1/knowledge/${it.id}/publish`, undefined, { success: `"${it.title}" diterbitkan.`, onOk: () => { if (detail?.source.id === it.id) void open(it.id); } }); };
  const archive = async (it: { id: string; title: string }) => { await a.run("POST", `/api/v1/knowledge/${it.id}/archive`, undefined, { success: `"${it.title}" diarsipkan.`, onOk: () => { if (detail?.source.id === it.id) setDetail(null); } }); };
  const saveAccess = async () => { if (detail) await a.run("PUT", `/api/v1/knowledge/${detail.source.id}/access`, { agentIds: access }, { success: "Akses agent disimpan.", onOk: () => void open(detail.source.id) }); };
  const runProbe = async () => {
    setHits(null);
    const r = await api<{ hits: Hit[] }>("GET", `/api/v1/knowledge-search?agentId=${encodeURIComponent(probe.agentId)}&q=${encodeURIComponent(probe.q)}`);
    if (!r.ok) { a.setError(r.error.message); return; }
    setHits(r.data.hits);
  };

  return (
    <>
      <div className="notice info" role="status">
        <strong>Knowledge belum dipakai AI</strong> (<Badge kind="na">Belum tersedia</Badge> — pemakaian oleh agent dibuat pada tahap berikutnya). Hanya versi <strong>terbit</strong> dari sumber <strong>aktif</strong> yang kelak boleh dibaca, dan hanya oleh agent yang <strong>dipilih</strong> versi agent itu <em>dan</em> <strong>diizinkan</strong> sumbernya. Harga, jadwal, dan link <strong>tidak</strong> diambil dari sini (hanya dari Kartu Program/Jadwal Aktif). Jangan unggah data pelanggan atau rahasia.
      </div>

      {canManage && (
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Tambah sumber</h2>
          <form onSubmit={create} aria-label="Tambah sumber knowledge">
            <div className="row">
              <div><label htmlFor="kn-title">Judul</label><input id="kn-title" required value={nw.title} maxLength={160} onChange={(e) => setNw({ ...nw, title: e.target.value })} /></div>
              <div><label htmlFor="kn-scope">Cakupan</label><select id="kn-scope" value={nw.scope} onChange={(e) => setNw({ ...nw, scope: e.target.value })}><option value="shared">Shared (perlu diizinkan per agent)</option><option value="agent">Khusus satu agent</option></select></div>
              {nw.scope === "agent" && <div><label htmlFor="kn-owner">Agent pemilik</label><select id="kn-owner" required value={nw.ownerAgentId} onChange={(e) => setNw({ ...nw, ownerAgentId: e.target.value })}><option value="">— pilih —</option>{agents.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>}
              <div><label htmlFor="kn-kind">Jenis</label><select id="kn-kind" value={nw.kind} onChange={(e) => { setNw({ ...nw, kind: e.target.value }); setFile(null); }}>{Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
            </div>
            {nw.kind === "teks" ? (
              <><label htmlFor="kn-text">Isi</label><textarea id="kn-text" required rows={8} className="mono" value={nw.text} maxLength={400000} onChange={(e) => setNw({ ...nw, text: e.target.value })} /></>
            ) : (
              <><label htmlFor="kn-file">Berkas {KIND[nw.kind]} (maks {MAX_FILE_BYTES / 1048576} MB)</label><input id="kn-file" type="file" accept={ACCEPT[nw.kind]} onChange={(e: ChangeEvent<HTMLInputElement>) => { setFile(e.target.files?.[0] ?? null); a.setError(null); }} />
                <p className="small muted">PDF harus berbasis teks (hasil scan/gambar ditolak; OCR di luar lingkup). Berkas yang terlindungi kata sandi ditolak.</p></>
            )}
            <Feedback error={a.error} ok={a.ok} />
            <button type="submit" disabled={a.pending}>Simpan sebagai draft</button>
          </form>
        </div>
      )}

      <div className="card tablewrap">
        <table>
          <thead><tr><th>Judul</th><th>Cakupan</th><th>Jenis</th><th>Status</th><th>Versi</th><th>Agent diizinkan</th><th /></tr></thead>
          <tbody>
            {items.length === 0 && <tr><td colSpan={7} className="muted">Belum ada sumber knowledge.</td></tr>}
            {items.map((it) => (
              <tr key={it.id}>
                <td><strong>{it.title}</strong> {it.isSample && <Badge kind="sample">CONTOH</Badge>}</td>
                <td>{it.scope === "shared" ? "Shared" : `Khusus: ${it.ownerAgentName ?? "—"}`}</td>
                <td>{KIND[it.kind]}</td>
                <td><Badge kind={STATUS[it.status]?.kind}>{STATUS[it.status]?.label ?? it.status}</Badge>{it.draftState === "gagal" && it.draftError && <div className="small muted">{ERROR_TEXT[it.draftError]}</div>}</td>
                <td className="small">{it.publishedVersionNo ? `terbit v${it.publishedVersionNo}` : "—"} {it.draftVersionNo && <span className="muted">· draft v{it.draftVersionNo}{it.draftState === "siap" ? " (siap ditinjau)" : it.draftState === "diproses" ? " (diproses)" : it.draftState === "gagal" ? " (gagal)" : ""}</span>}</td>
                <td>{it.scope === "shared" ? it.allowedAgents : "pemilik"}</td>
                <td style={{ whiteSpace: "nowrap" }}>
                  <button type="button" className="secondary" onClick={() => void open(it.id)}>Buka</button>{" "}
                  {canPublish && it.draftState === "siap" && it.status !== "diarsipkan" && <button type="button" disabled={a.pending} onClick={() => void publish(it)}>Terbitkan v{it.draftVersionNo}</button>}{" "}
                  {canPublish && it.status !== "diarsipkan" && <button type="button" className="secondary" disabled={a.pending} onClick={() => void archive(it)}>Arsipkan</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {detail && (
        <div className="card" aria-label={`Sumber ${detail.source.title}`}>
          <h2 style={{ marginTop: 0 }}>{detail.source.title} {detail.source.isSample && <Badge kind="sample">CONTOH</Badge>}</h2>
          <p className="small">{KIND[detail.source.kind]} · Riwayat: {detail.versions.map((v) => `v${v.versionNo} ${v.status}${v.errorCategory ? ` (${v.errorCategory})` : ""}`).join(" · ")}</p>
          {detail.versions.find((v) => v.status === "draft")?.errorCategory && <Notice kind="error">{ERROR_TEXT[detail.versions.find((v) => v.status === "draft")!.errorCategory!]}</Notice>}
          {canManage && detail.source.status !== "diarsipkan" ? (
            <form onSubmit={save} aria-label="Ubah sumber">
              <p className="small muted">{detail.draftText !== null ? "Mengubah draft yang ada." : "Menyimpan akan membuat draft baru; versi terbit tetap dilayani sampai draft diterbitkan."}</p>
              <label htmlFor="ed-title">Judul</label><input id="ed-title" value={edit.title} maxLength={160} onChange={(e) => setEdit({ ...edit, title: e.target.value })} />
              {detail.source.kind === "teks" ? (
                <><label htmlFor="ed-text">Isi</label><textarea id="ed-text" rows={14} className="mono" value={edit.text} maxLength={400000} onChange={(e) => setEdit({ ...edit, text: e.target.value })} /></>
              ) : (
                <><label htmlFor="ed-file">Ganti berkas (opsional)</label><input id="ed-file" type="file" accept={ACCEPT[detail.source.kind]} onChange={(e) => setEditFile(e.target.files?.[0] ?? null)} />
                  <details open><summary>Isi hasil ekstraksi (hanya baca)</summary><pre className="mono small" style={{ whiteSpace: "pre-wrap" }}>{detail.draftText ?? detail.publishedText ?? "(kosong)"}</pre></details></>
              )}
              <Feedback error={a.error} ok={a.ok} />
              <button type="submit" disabled={a.pending}>Simpan draft</button>
            </form>
          ) : (
            <details open><summary>Isi (hanya baca)</summary><pre className="mono small" style={{ whiteSpace: "pre-wrap" }}>{detail.draftText ?? detail.publishedText ?? "(kosong)"}</pre></details>
          )}
          {detail.publishedText !== null && detail.draftText !== null && <details style={{ marginTop: ".5rem" }}><summary>Versi terbit (hanya baca)</summary><pre className="mono small" style={{ whiteSpace: "pre-wrap" }}>{detail.publishedText}</pre></details>}
          {detail.source.scope === "shared" && detail.source.status !== "diarsipkan" && (
            <fieldset style={{ marginTop: ".75rem" }}>
              <legend>Agent yang diizinkan memakai sumber ini</legend>
              {agents.length === 0 && <p className="small muted">Belum ada agent. Agent dibuat pada butir berikutnya.</p>}
              {agents.map((x) => (
                <label key={x.id} style={{ display: "block" }}><input type="checkbox" disabled={!canPublish} checked={access.includes(x.id)} onChange={(e) => setAccess(e.target.checked ? [...access, x.id] : access.filter((i) => i !== x.id))} /> {x.name}{x.status !== "aktif" && <span className="muted"> (nonaktif)</span>}</label>
              ))}
              <p className="small muted">Izin ini baru berlaku bila versi agent juga <em>memilih</em> sumber ini (akses dua arah).</p>
              {canPublish ? <button type="button" disabled={a.pending} onClick={() => void saveAccess()}>Simpan akses</button> : <p className="small muted">Mengubah akses memerlukan izin “Terbitkan knowledge”.</p>}
            </fieldset>
          )}
        </div>
      )}

      {canManage && (
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Uji pencarian</h2>
          <p className="small muted">Menampilkan apa yang <strong>akan ditemukan</strong> agent tertentu (hanya sumber aktif, versi terbit, akses dua arah). Ini bukan jawaban AI.</p>
          <div className="row">
            <div><label htmlFor="pr-agent">Agent</label><select id="pr-agent" value={probe.agentId} onChange={(e) => setProbe({ ...probe, agentId: e.target.value })}><option value="">— pilih —</option>{agents.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>
            <div><label htmlFor="pr-q">Kata kunci</label><input id="pr-q" value={probe.q} maxLength={300} onChange={(e) => setProbe({ ...probe, q: e.target.value })} /></div>
          </div>
          <button type="button" className="secondary" disabled={!probe.agentId || !probe.q.trim()} onClick={() => void runProbe()}>Cari</button>
          {hits && (hits.length === 0 ? <Notice kind="info">Tidak ada sumber yang cocok dan boleh dibaca agent ini.</Notice> : <ul>{hits.map((h) => <li key={h.sourceId}><strong>{h.title}</strong> v{h.versionNo}{h.truncated && <span className="muted"> (dipotong)</span>}<div className="small mono" style={{ whiteSpace: "pre-wrap" }}>{h.excerpt.slice(0, 240)}{h.excerpt.length > 240 ? "…" : ""}</div></li>)}</ul>)}
        </div>
      )}
    </>
  );
}
