"use client";
/**
 * Definisi pipeline (GLOBAL; pengelola semua channel): pipeline, status berkategori Terbuka/Menang/Gagal, alasan gagal, kategori keluhan.
 * ASUMSI (D-11, D-23: keputusan masih Terbuka): isi default hanyalah usulan; semuanya dapat diubah/diarsipkan. Tidak ada penghapusan — diarsipkan.
 */
import { useState, type FormEvent } from "react";
import { Badge } from "./ui";
import { Feedback, Notice, useAction } from "./client";
import type { Def } from "./pipeline-table";

type FullDef = Omit<Def, "statuses"> & { status: "aktif" | "arsip"; isDefault: boolean; statuses: (Def["statuses"][number] & { items?: number; position: number })[] };
const CAT: [string, string][] = [["terbuka", "Terbuka"], ["menang", "Menang"], ["gagal", "Gagal"]];

export function PipelineDefinitions({ defs }: { defs: FullDef[] }) {
  const a = useAction(); // tombol pipeline default
  const c = useAction(); // formulir pipeline baru (state terpisah agar pesan tidak tampil dua kali)
  const [np, setNp] = useState({ name: "", kind: "umum", statuses: "Baru | terbuka\nDiproses | terbuka\nSelesai | menang\nBatal | gagal", failReasons: "Tidak merespons\nLainnya", categories: "" });
  const create = async (e: FormEvent) => {
    e.preventDefault();
    const statuses = np.statuses.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => { const [name, category] = l.split("|").map((x) => x.trim()); return { name: name ?? "", category: (category ?? "terbuka").toLowerCase() }; });
    const r = await c.run("POST", "/api/v1/pipelines", { name: np.name, kind: np.kind, statuses, failReasons: np.failReasons.split("\n").map((x) => x.trim()).filter(Boolean), complaintCategories: np.kind === "komplain" ? np.categories.split("\n").map((x) => x.trim()).filter(Boolean) : [] }, { success: "Pipeline dibuat." });
    if (r.ok) setNp({ ...np, name: "" });
  };
  return (
    <>
      <Notice kind="info">
        Isi bawaan tiga pipeline (Admisi, Kemitraan, Komplain Hotline) dan enam kategori keluhan adalah <strong>usulan default</strong> <Badge kind="sample">ASUMSI D-11 · D-23</Badge> — keputusan pemilik belum ditetapkan. Daftar alasan gagal contoh adalah usulan pembangun dan wajib ditinjau.
      </Notice>
      <div className="card">
        <button type="button" disabled={a.pending} onClick={() => void a.run("POST", "/api/v1/pipeline-defaults", undefined, { success: "Pipeline default yang belum ada sudah dibuat." })}>Buat tiga pipeline default (yang belum ada)</button>
        <p className="small muted">Aman diulang: pipeline yang sudah ada (berdasarkan nama) tidak diubah.</p>
        <Feedback error={a.error} ok={a.ok} />
      </div>
      {defs.map((d) => <PipelineCard key={d.id} d={d} />)}
      <form className="card" onSubmit={create} aria-label="Buat pipeline">
        <h2 style={{ marginTop: 0 }}>Buat pipeline baru</h2>
        <div className="row">
          <div><label htmlFor="np-name">Nama</label><input id="np-name" value={np.name} maxLength={80} required onChange={(e) => setNp({ ...np, name: e.target.value })} /></div>
          <div><label htmlFor="np-kind">Jenis</label><select id="np-kind" value={np.kind} onChange={(e) => setNp({ ...np, kind: e.target.value })}><option value="umum">Umum</option><option value="komplain">Komplain (memakai kategori keluhan)</option></select></div>
        </div>
        <label htmlFor="np-st">Status (satu per baris: <code className="mono">nama | kategori</code>, kategori: terbuka / menang / gagal)</label>
        <textarea id="np-st" rows={5} value={np.statuses} onChange={(e) => setNp({ ...np, statuses: e.target.value })} />
        <label htmlFor="np-fr">Alasan gagal (satu per baris; wajib bila ada status Gagal)</label>
        <textarea id="np-fr" rows={3} value={np.failReasons} onChange={(e) => setNp({ ...np, failReasons: e.target.value })} />
        {np.kind === "komplain" && <><label htmlFor="np-cat">Kategori keluhan (satu per baris)</label><textarea id="np-cat" rows={3} value={np.categories} onChange={(e) => setNp({ ...np, categories: e.target.value })} /></>}
        <Feedback error={c.error} ok={c.ok} />
        <button type="submit" disabled={c.pending}>Buat pipeline</button>
      </form>
    </>
  );
}

function PipelineCard({ d }: { d: FullDef }) {
  const a = useAction();
  const [name, setName] = useState(d.name);
  const [ns, setNs] = useState({ name: "", category: "terbuka" });
  const [opt, setOpt] = useState({ kind: "alasan_gagal" as "alasan_gagal" | "kategori_keluhan", name: "" });
  const [edit, setEdit] = useState<{ id: string; name: string; category: string } | null>(null);
  return (
    <div className="card">
      <div style={{ display: "flex", justifyContent: "space-between", gap: ".5rem", flexWrap: "wrap", alignItems: "center" }}>
        <h2 style={{ margin: 0 }}>{d.name} {d.kind === "komplain" && <Badge>Komplain</Badge>} {d.isDefault && <Badge kind="sample">DEFAULT D-11</Badge>} {d.status === "arsip" && <Badge kind="na">Arsip</Badge>}</h2>
        <div style={{ display: "flex", gap: ".4rem" }}>
          <input aria-label="Nama pipeline" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} style={{ width: 200 }} />
          <button type="button" className="secondary" disabled={a.pending || name.trim() === d.name} onClick={() => void a.run("PATCH", `/api/v1/pipelines/${d.id}`, { name }, { success: "Nama diubah." })}>Ganti nama</button>
          <button type="button" className="secondary" disabled={a.pending} onClick={() => void a.run("PATCH", `/api/v1/pipelines/${d.id}`, { archived: d.status === "aktif" }, { success: d.status === "aktif" ? "Pipeline diarsipkan." : "Pipeline dipulihkan." })}>{d.status === "aktif" ? "Arsipkan" : "Pulihkan"}</button>
        </div>
      </div>
      <table>
        <thead><tr><th>Status</th><th>Kategori</th><th>Data aktif</th><th /></tr></thead>
        <tbody>
          {d.statuses.map((s) => (
            <tr key={s.id} style={s.status === "arsip" ? { opacity: 0.6 } : undefined}>
              <td>{edit?.id === s.id ? <input aria-label="Nama status" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /> : s.name}{s.status === "arsip" && <> <Badge kind="na">Arsip</Badge></>}</td>
              <td>{edit?.id === s.id ? <select aria-label="Kategori" value={edit.category} onChange={(e) => setEdit({ ...edit, category: e.target.value })}>{CAT.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select> : <Badge kind={s.category === "menang" ? "ok" : s.category === "gagal" ? "bad" : undefined}>{CAT.find(([k]) => k === s.category)?.[1]}</Badge>}</td>
              <td>{s.items ?? "—"}</td>
              <td style={{ whiteSpace: "nowrap" }}>
                {edit?.id === s.id
                  ? <><button type="button" disabled={a.pending} onClick={async () => { const r = await a.run("PATCH", `/api/v1/pipeline-statuses/${s.id}`, { name: edit.name, category: edit.category }, { success: "Status disimpan." }); if (r.ok) setEdit(null); }}>Simpan</button> <button type="button" className="secondary" onClick={() => setEdit(null)}>Batal</button></>
                  : <><button type="button" className="secondary" onClick={() => setEdit({ id: s.id, name: s.name, category: s.category })}>Ubah</button> <button type="button" className="secondary" disabled={a.pending} onClick={() => void a.run("PATCH", `/api/v1/pipeline-statuses/${s.id}`, { archived: s.status === "aktif" }, { success: s.status === "aktif" ? "Status diarsipkan." : "Status dipulihkan." })}>{s.status === "aktif" ? "Arsipkan" : "Pulihkan"}</button></>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <form className="row" aria-label={`Tambah status ${d.name}`} onSubmit={async (e) => { e.preventDefault(); const r = await a.run("POST", `/api/v1/pipelines/${d.id}/statuses`, ns, { success: "Status ditambahkan." }); if (r.ok) setNs({ ...ns, name: "" }); }} style={{ marginTop: ".5rem" }}>
        <div><label htmlFor={`ns-${d.id}`}>Status baru</label><input id={`ns-${d.id}`} value={ns.name} maxLength={60} required onChange={(e) => setNs({ ...ns, name: e.target.value })} /></div>
        <div><label htmlFor={`nc-${d.id}`}>Kategori</label><select id={`nc-${d.id}`} value={ns.category} onChange={(e) => setNs({ ...ns, category: e.target.value })}>{CAT.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
        <div className="auto"><button type="submit" disabled={a.pending}>Tambah status</button></div>
      </form>
      <p className="small muted">Kategori dan arsip status dikunci selama masih ada data aktif pada status itu (pindahkan datanya dulu). Pipeline harus punya minimal satu status Terbuka aktif.</p>
      <div className="row">
        <div>
          <strong>Alasan gagal</strong>
          <ul className="small" style={{ margin: ".2rem 0", paddingLeft: "1rem" }}>
            {d.failReasons.map((r) => <li key={r.id} style={r.status === "arsip" ? { opacity: 0.6 } : undefined}>{r.name}{r.status === "arsip" && " (arsip)"} <button type="button" className="link" disabled={a.pending} onClick={() => void a.run("PATCH", `/api/v1/pipeline-options/${r.id}`, { archived: r.status === "aktif" }, { success: "Disimpan." })}>{r.status === "aktif" ? "arsipkan" : "pulihkan"}</button></li>)}
            {d.failReasons.length === 0 && <li className="muted">Belum ada.</li>}
          </ul>
        </div>
        {d.kind === "komplain" && (
          <div>
            <strong>Kategori keluhan <Badge kind="sample">ASUMSI D-23</Badge></strong>
            <ul className="small" style={{ margin: ".2rem 0", paddingLeft: "1rem" }}>
              {d.complaintCategories.map((r) => <li key={r.id} style={r.status === "arsip" ? { opacity: 0.6 } : undefined}>{r.name}{r.status === "arsip" && " (arsip)"} <button type="button" className="link" disabled={a.pending} onClick={() => void a.run("PATCH", `/api/v1/pipeline-options/${r.id}`, { archived: r.status === "aktif" }, { success: "Disimpan." })}>{r.status === "aktif" ? "arsipkan" : "pulihkan"}</button></li>)}
            </ul>
          </div>
        )}
      </div>
      <form className="row" aria-label={`Tambah pilihan ${d.name}`} onSubmit={async (e) => { e.preventDefault(); const r = await a.run("POST", `/api/v1/pipelines/${d.id}/options`, opt, { success: "Pilihan ditambahkan." }); if (r.ok) setOpt({ ...opt, name: "" }); }}>
        <div><label htmlFor={`ok-${d.id}`}>Jenis pilihan</label><select id={`ok-${d.id}`} value={opt.kind} onChange={(e) => setOpt({ ...opt, kind: e.target.value as typeof opt.kind })}><option value="alasan_gagal">Alasan gagal</option>{d.kind === "komplain" && <option value="kategori_keluhan">Kategori keluhan</option>}</select></div>
        <div><label htmlFor={`on-${d.id}`}>Nama</label><input id={`on-${d.id}`} value={opt.name} maxLength={80} required onChange={(e) => setOpt({ ...opt, name: e.target.value })} /></div>
        <div className="auto"><button type="submit" disabled={a.pending}>Tambah</button></div>
      </form>
      <Feedback error={a.error} ok={a.ok} />
    </div>
  );
}
