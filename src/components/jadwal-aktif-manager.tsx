"use client";
import { useMemo, useState, type ChangeEvent, type FormEvent } from "react";
import { Badge } from "./ui";
import { Feedback, Notice, useAction } from "./client";

type Batch = {
  id: string; kode: string; batchCode: string; program: string; skema: string; kota: string; manualStatus: string; cutoffAt: string | null; cutoffWib: string | null;
  trainingDates: string | null; durationText: string | null; examDate: string | null; examLocation: string | null; method: string | null; priceText: string | null; dpText: string | null;
  quotaText: string | null; registrationUrl: string | null; flyerRef: string | null; internalNote: string | null; publishStatus: string; isSample: boolean; version: number;
  statusEfektif: string; offerable: boolean; kelengkapan: string[]; kodeTanpaKartu: boolean;
};
type RowReport = { line: number; kode: string; batchCode: string; skema: string; kota: string; outcome: string; reasons: string[]; warnings: string[]; action?: string };
type ImportReport =
  | { ok: false; error: string; applied: false }
  | { ok: true; applied: boolean; delimiter: string; rows: RowReport[]; counts: Record<string, number>; message?: string };

const MANUAL: Record<string, string> = { buka: "Buka", tutup: "Tutup", penuh: "Penuh", belum_ada_jadwal: "Belum ada jadwal" };
const EFEKTIF: Record<string, [string, "ok" | "warn" | "bad" | "na"]> = {
  terbuka: ["Terbuka", "ok"], tutup: ["Tutup", "na"], penuh: ["Penuh", "na"], belum_ada_jadwal: ["Belum ada jadwal", "na"], cutoff_belum_diisi: ["Cut-off kosong", "warn"],
  cutoff_lewat: ["Cut-off lewat", "bad"], status_tidak_dikenal: ["Status tak dikenal", "bad"], waktu_tidak_valid: ["Waktu tidak valid", "bad"],
};
const PUB: Record<string, [string, "ok" | "warn" | "na"]> = { draft: ["Draft", "warn"], terbit: ["Terbit", "ok"], diarsipkan: ["Diarsipkan", "na"] };
const AKSI: Record<string, string> = { baru: "Baru", diperbarui: "Diperbarui", kembali_ke_draft: "Kembali ke draft", tidak_berubah: "Tidak berubah" };
const FIELDS = [
  ["batchCode", "Kode batch"], ["program", "Program"], ["skema", "Skema"], ["kota", "Kota"], ["trainingDates", "Tanggal diklat"], ["durationText", "Durasi & jam diklat"], ["examDate", "Tanggal uji kompetensi"],
  ["examLocation", "Lokasi uji"], ["method", "Metode"], ["priceText", "Investasi"], ["dpText", "DP"], ["quotaText", "Kuota"], ["registrationUrl", "Link pendaftaran"], ["flyerRef", "Flyer (referensi teks)"], ["internalNote", "Catatan internal"],
] as const;
type FieldKey = (typeof FIELDS)[number][0];

export function JadwalAktifManager({ items, header, canManage, canPublish }: { items: Batch[]; header: string; canManage: boolean; canPublish: boolean }) {
  const a = useAction();
  const [q, setQ] = useState("");
  const [pub, setPub] = useState("");
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [edit, setEdit] = useState<{ row: Batch; vals: Record<string, string>; status: string; cutoff: string } | null>(null);
  const [text, setText] = useState("");
  const [partial, setPartial] = useState(false);
  const [report, setReport] = useState<ImportReport | null>(null);

  const shown = useMemo(() => items.filter((r) => (!pub || r.publishStatus === pub) && (!q.trim() || `${r.kode} ${r.batchCode} ${r.program} ${r.kota} ${r.skema}`.toLowerCase().includes(q.trim().toLowerCase()))), [items, q, pub]);
  const drafts = shown.filter((r) => r.publishStatus === "draft");
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => { const f = e.target.files?.[0]; if (f) { setText(await f.text()); setReport(null); } };
  const doImport = async (dryRun: boolean) => {
    setReport(null);
    await a.run<ImportReport>("POST", "/api/v1/program-batch-imports", { text, dryRun, acceptPartial: partial }, { refresh: !dryRun, success: dryRun ? undefined : "Impor diproses.", onOk: (d) => { setReport(d); if (!dryRun && d.ok && d.applied) setText(""); } });
  };
  const template = () => {
    const url = URL.createObjectURL(new Blob([header + "\n"], { type: "text/csv;charset=utf-8" }));
    const l = document.createElement("a"); l.href = url; l.download = "template-jadwal-aktif.csv"; l.click(); URL.revokeObjectURL(url);
  };
  const openEdit = (r: Batch) => setEdit({ row: r, vals: Object.fromEntries(FIELDS.map(([k]) => [k, (r[k as keyof Batch] as string | null) ?? ""])), status: r.manualStatus, cutoff: r.cutoffWib ?? "" });
  const saveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!edit) return;
    const body: Record<string, unknown> = { expectedVersion: edit.row.version };
    for (const [k] of FIELDS) { const was = ((edit.row[k as keyof Batch] as string | null) ?? ""); if (edit.vals[k] !== was) body[k] = edit.vals[k] === "" ? null : edit.vals[k]; }
    if (edit.status !== edit.row.manualStatus) body.manualStatus = edit.status;
    if (edit.cutoff !== (edit.row.cutoffWib ?? "")) body.cutoff = edit.cutoff === "" ? null : edit.cutoff;
    if (Object.keys(body).length === 1) { a.setError("Tidak ada perubahan."); return; }
    await a.run<{ kembaliKeDraft: boolean }>("PATCH", `/api/v1/program-batches/${edit.row.id}`, body, { onOk: (d) => { setEdit(null); a.setOk(d.kembaliKeDraft ? "Disimpan. Data penawaran berubah → baris kembali ke DRAFT dan tidak ditawarkan sampai diterbitkan ulang." : "Disimpan."); } });
  };
  const quick = (r: Batch, status: string) => a.run("PATCH", `/api/v1/program-batches/${r.id}`, { expectedVersion: r.version, manualStatus: status }, { success: `${r.kode} ${r.batchCode}: ${MANUAL[status]}.` });
  const publishSel = () => a.run<{ published: number; skipped: { reason: string }[] }>("POST", "/api/v1/program-batch-publications", { ids: [...sel] }, { onOk: (d) => { a.setOk(`${d.published} baris diterbitkan${d.skipped.length ? `; ${d.skipped.length} dilewati (${[...new Set(d.skipped.map((s) => s.reason))].join("; ")})` : ""}.`); setSel(new Set()); } });

  return (
    <>
      <div className="notice info" role="status">
        <strong>JADWAL AKTIF adalah satu-satunya sumber</strong> tanggal, cut-off, harga, DP, dan link (D-25). <strong>Status efektif dihitung sistem</strong>: terbuka hanya bila Status = Buka <em>dan</em> cut-off belum lewat (WIB; tepat pada cut-off sudah tutup). Hanya baris <strong>Terbit</strong> yang kelak boleh ditawarkan AI; AI <strong>belum</strong> memakainya (Belum tersedia). Mengubah data penawaran pada baris terbit mengembalikannya ke <strong>draft</strong>; menutup (Tutup/Penuh) tidak.
      </div>

      {canManage && (
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Impor CSV</h2>
          <p className="small muted">Judul kolom harus persis template pemilik. Pemisah koma, titik koma, atau tab (tempel dari spreadsheet). Cut-off: <code className="mono">2027-01-15 23:59 WIB</code>. Sel <code className="mono">[ISI]</code>, kosong, atau <code className="mono">-</code> dianggap tidak ada, bukan nilai. Baris yang salah <strong>ditolak</strong> beserta alasannya; tidak ada nilai yang ditebak. Hasil impor selalu <strong>draft</strong>.</p>
          <p><button type="button" className="secondary" onClick={template}>Unduh template (judul kolom)</button></p>
          <label htmlFor="ja-file">Berkas .csv / .tsv / .txt</label>
          <input id="ja-file" type="file" accept=".csv,.tsv,.txt,text/csv,text/plain" onChange={onFile} />
          <label htmlFor="ja-text">Isi CSV (tempel atau pilih berkas)</label>
          <textarea id="ja-text" rows={7} className="mono" value={text} maxLength={1000000} onChange={(e) => { setText(e.target.value); setReport(null); }} />
          <p className="small"><label><input type="checkbox" checked={partial} onChange={(e) => setPartial(e.target.checked)} /> Jika ada baris ditolak, terapkan hanya baris yang diterima (bawaan: tidak ada yang diterapkan)</label></p>
          <Feedback error={a.error} ok={a.ok} />
          <p>
            <button type="button" className="secondary" disabled={a.pending || !text.trim()} onClick={() => void doImport(true)}>Periksa (tidak menyimpan)</button>{" "}
            <button type="button" disabled={a.pending || !text.trim() || !report} onClick={() => void doImport(false)}>Terapkan impor</button>
          </p>
          {report && !report.ok && <Notice kind="error">{report.error}</Notice>}
          {report && report.ok && (
            <>
              <Notice kind={report.applied ? "ok" : report.counts.ditolak ? "warn" : "info"}>
                {report.applied ? "Diterapkan. " : "Pratinjau. "}Diterima {report.counts.diterima} · ditolak {report.counts.ditolak} · baru {report.counts.baru} · diperbarui {report.counts.diperbarui} · kembali ke draft {report.counts.kembali_ke_draft} · tidak berubah {report.counts.tidak_berubah}. {report.message}
              </Notice>
              <div className="tablewrap">
                <table>
                  <thead><tr><th>Baris</th><th>KODE · batch</th><th>Hasil</th><th>Tindakan</th><th>Alasan / peringatan</th></tr></thead>
                  <tbody>
                    {report.rows.map((r) => (
                      <tr key={r.line}>
                        <td>{r.line}</td><td className="mono">{r.kode || "—"} · {r.batchCode || "—"}{r.skema ? ` · ${r.skema}` : ""}{r.kota ? ` · ${r.kota}` : ""}</td>
                        <td><Badge kind={r.outcome === "diterima" ? "ok" : "bad"}>{r.outcome === "diterima" ? "Diterima" : "Ditolak"}</Badge></td>
                        <td>{r.action ? AKSI[r.action] ?? r.action : "—"}</td>
                        <td className="small">{r.reasons.map((x) => <div key={x}><strong>✗</strong> {x}</div>)}{r.warnings.map((x) => <div key={x} className="muted">⚠ {x}</div>)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      <div className="card">
        <div className="row">
          <div><label htmlFor="jf-q">Cari (KODE, batch, program, kota)</label><input id="jf-q" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <div><label htmlFor="jf-pub">Publikasi</label><select id="jf-pub" value={pub} onChange={(e) => setPub(e.target.value)}><option value="">Semua</option><option value="draft">Draft</option><option value="terbit">Terbit</option><option value="diarsipkan">Diarsipkan</option></select></div>
        </div>
        {canPublish && <p><button type="button" disabled={a.pending || sel.size === 0} onClick={() => void publishSel()}>Terbitkan terpilih ({sel.size})</button> <button type="button" className="secondary" onClick={() => setSel(new Set(drafts.map((d) => d.id)))}>Pilih semua draft ({drafts.length})</button></p>}
        {!canManage && <Feedback error={a.error} ok={a.ok} />}
      </div>

      <div className="card tablewrap">
        <table>
          <thead><tr>{canPublish && <th />}<th>KODE · batch</th><th>Skema · kota</th><th>Status manual</th><th>Cut-off (WIB)</th><th>Status efektif</th><th>Investasi · DP</th><th>Link</th><th>Publikasi</th><th>Catatan</th><th /></tr></thead>
          <tbody>
            {shown.length === 0 && <tr><td colSpan={11} className="muted">Belum ada baris jadwal{items.length > 0 ? " yang cocok dengan filter" : ". Impor CSV dari pemilik di atas"}.</td></tr>}
            {shown.map((r) => {
              const [elabel, ekind] = EFEKTIF[r.statusEfektif] ?? [r.statusEfektif, "na" as const];
              const [plabel, pkind] = PUB[r.publishStatus] ?? [r.publishStatus, "na" as const];
              return (
                <tr key={r.id}>
                  {canPublish && <td>{r.publishStatus === "draft" && <input type="checkbox" aria-label={`Pilih ${r.kode} ${r.batchCode}`} checked={sel.has(r.id)} onChange={() => toggle(r.id)} />}</td>}
                  <td><strong className="mono">{r.kode}</strong> · {r.batchCode || "—"} {r.isSample && <Badge kind="sample">CONTOH</Badge>}</td>
                  <td>{[r.skema, r.kota].filter(Boolean).join(" · ") || "—"}</td>
                  <td>{MANUAL[r.manualStatus] ?? r.manualStatus}</td>
                  <td className="mono">{r.cutoffWib ?? "—"}</td>
                  <td><Badge kind={ekind}>{elabel}</Badge> {r.offerable && <span className="small muted">ditawarkan</span>}</td>
                  <td>{r.priceText ?? "—"} · {r.dpText ?? "—"}</td>
                  <td>{r.registrationUrl ? <a href={r.registrationUrl} target="_blank" rel="noreferrer noopener">buka</a> : "—"}</td>
                  <td><Badge kind={pkind}>{plabel}</Badge> <span className="small muted">v{r.version}</span></td>
                  <td className="small">{r.kelengkapan.length > 0 && <div><Badge kind="warn">Belum lengkap</Badge> {r.kelengkapan.join(", ")}</div>}{r.kodeTanpaKartu && <div className="muted">KODE belum punya kartu</div>}</td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    {canManage && r.publishStatus !== "diarsipkan" && <button type="button" className="secondary" onClick={() => openEdit(r)}>Ubah</button>}{" "}
                    {canManage && r.publishStatus !== "diarsipkan" && r.manualStatus === "buka" && <button type="button" className="secondary" disabled={a.pending} onClick={() => void quick(r, "tutup")}>Tutup</button>}{" "}
                    {canManage && r.publishStatus !== "diarsipkan" && r.manualStatus === "buka" && <button type="button" className="secondary" disabled={a.pending} onClick={() => void quick(r, "penuh")}>Penuh</button>}{" "}
                    {canManage && r.publishStatus === "draft" && <button type="button" className="secondary" disabled={a.pending} onClick={() => void a.run("DELETE", `/api/v1/program-batches/${r.id}`, undefined, { success: "Draft dihapus." })}>Hapus</button>}{" "}
                    {canPublish && r.publishStatus === "terbit" && <button type="button" className="secondary" disabled={a.pending} onClick={() => void a.run("POST", `/api/v1/program-batches/${r.id}/archive`, undefined, { success: "Baris diarsipkan." })}>Arsipkan</button>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {edit && (
        <form className="card" onSubmit={saveEdit} aria-label={`Ubah ${edit.row.kode} ${edit.row.batchCode}`}>
          <h2 style={{ marginTop: 0 }}>Ubah {edit.row.kode} · {edit.row.batchCode || "—"} <span className="small muted">(versi {edit.row.version})</span></h2>
          {edit.row.publishStatus === "terbit" && <Notice kind="warn">Baris ini <strong>terbit</strong>. Mengubah data penawaran (tanggal, harga, DP, link, cut-off, dll.) atau membuka kembali baris yang ditutup akan mengembalikannya ke <strong>draft</strong>. Mengubah Status menjadi Tutup/Penuh tetap terbit.</Notice>}
          <div className="row">
            <div><label htmlFor="eb-status">Status manual</label><select id="eb-status" value={edit.status} onChange={(e) => setEdit({ ...edit, status: e.target.value })}>{Object.entries(MANUAL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
            <div><label htmlFor="eb-cutoff">Cut-off (YYYY-MM-DD HH:mm WIB; kosong = belum diisi)</label><input id="eb-cutoff" value={edit.cutoff} onChange={(e) => setEdit({ ...edit, cutoff: e.target.value })} placeholder="2027-01-15 23:59 WIB" /></div>
          </div>
          <div className="row">
            {FIELDS.map(([k, label]) => <div key={k}><label htmlFor={`eb-${k}`}>{label}</label><input id={`eb-${k}`} value={edit.vals[k as FieldKey] ?? ""} onChange={(e) => setEdit({ ...edit, vals: { ...edit.vals, [k]: e.target.value } })} /></div>)}
          </div>
          <p className="small muted">KODE ({edit.row.kode}) tidak dapat diubah; buat baris baru untuk KODE lain. Flyer hanya disimpan sebagai referensi teks (pengiriman media flyer: Belum tersedia).</p>
          <Feedback error={a.error} ok={null} />
          <button type="submit" disabled={a.pending}>Simpan</button> <button type="button" className="secondary" onClick={() => { setEdit(null); a.setError(null); }}>Batal</button>
        </form>
      )}
    </>
  );
}
