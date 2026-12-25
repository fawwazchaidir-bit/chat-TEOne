"use client";
import { useState, type ChangeEvent, type FormEvent } from "react";
import { Badge } from "./ui";
import { Feedback, Notice, useAction, useApi } from "./client";

type Card = {
  id: string; code: string; status: string; isSample: boolean; name: string | null; programType: string | null; priceRule: string | null; sourceVersion: string | null;
  reviewDueOn: string | null; reviewOverdue: boolean; placeholderCount: number; draftVersionNo: number | null; publishedVersionNo: number | null; codes: string[]; batches: { total: number; terbit: number };
};
type Version = { id: string; versionNo: number; status: string; name: string | null; programType: string | null; priceRule: string | null; sourceVersion: string | null; reviewDueOn: string | null; sourceText: string | null; sourceName: string | null; requirements: string | null };
type Detail = { card: { id: string; code: string; status: string; isSample: boolean }; codes: string[]; draft: Version | null; published: Version | null; history: { id: string; versionNo: number; status: string; sourceVersion: string | null }[]; reviewOverdue: boolean; publishProblems: string[] };
type Report =
  | { ok: false; errors: string[]; warnings: string[]; applied: false }
  | { ok: true; applied: boolean; action: string; conflicts: string[]; warnings: string[]; card: { code: string; name: string; programType: string; priceRule: string | null; codes: string[]; sourceVersion: string | null; reviewDueOn: string | null; placeholderCount: number } };

const TIPE: Record<string, string> = { TERJADWAL: "Terjadwal", SESUAI_PERMINTAAN: "Sesuai permintaan", JOB_B2B: "Job 2 (B2B)" };
const ATURAN: Record<string, string> = { LANGSUNG: "Harga langsung", GERBANG_SYARAT: "Gerbang syarat", TANPA_HARGA: "Tanpa harga" };
const AKSI: Record<string, string> = { kartu_baru: "Kartu baru (disimpan sebagai draft)", draft_diperbarui: "Draft yang ada diperbarui", versi_baru: "Versi baru (draft)", tidak_berubah: "Tidak ada perubahan" };

export function ProgramCardsManager({ items, canManage, canPublish }: { items: Card[]; canManage: boolean; canPublish: boolean }) {
  const a = useAction();
  const api = useApi();
  const [text, setText] = useState("");
  const [fileName, setFileName] = useState("");
  const [report, setReport] = useState<Report | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [form, setForm] = useState({ name: "", programType: "TERJADWAL", priceRule: "", reviewDueOn: "", sourceVersion: "", sourceText: "", requirements: "" });
  const [nw, setNw] = useState({ code: "", name: "", programType: "TERJADWAL", priceRule: "", codes: "" });

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setFileName(f.name); setText(await f.text()); setReport(null);
  };
  const doImport = async (dryRun: boolean) => {
    setReport(null);
    await a.run<Report>("POST", "/api/v1/program-card-imports", { text, fileName: fileName || "kartu.md", dryRun }, { refresh: !dryRun, success: dryRun ? undefined : "Impor diterapkan.", onOk: (d) => { setReport(d); if (!dryRun && d.ok && d.applied) { setText(""); setFileName(""); } } });
  };
  const open = async (id: string) => {
    const r = await api<Detail>("GET", `/api/v1/program-cards/${id}`);
    if (!r.ok) { a.setError(r.error.message); return; }
    setDetail(r.data);
    const v = r.data.draft ?? r.data.published;
    setForm({ name: v?.name ?? "", programType: v?.programType ?? "TERJADWAL", priceRule: v?.priceRule ?? "", reviewDueOn: v?.reviewDueOn ?? "", sourceVersion: v?.sourceVersion ?? "", sourceText: v?.sourceText ?? "", requirements: v?.requirements ?? "" });
  };
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    await a.run("PATCH", `/api/v1/program-cards/${detail.card.id}`, { name: form.name, programType: form.programType, priceRule: form.priceRule || null, reviewDueOn: form.reviewDueOn || null, sourceVersion: form.sourceVersion || null, sourceText: form.sourceText, requirements: form.requirements.trim() || null }, { success: "Draft disimpan.", onOk: () => void open(detail.card.id) });
  };
  const create = async (e: FormEvent) => {
    e.preventDefault();
    await a.run("POST", "/api/v1/program-cards", { code: nw.code, name: nw.name, programType: nw.programType, priceRule: nw.priceRule || null, ...(nw.codes.trim() ? { codes: nw.codes.split(",").map((x) => x.trim()).filter(Boolean) } : {}) }, { success: "Kartu dibuat sebagai draft.", onOk: () => setNw({ code: "", name: "", programType: "TERJADWAL", priceRule: "", codes: "" }) });
  };
  const publish = async (c: Card) => { await a.run("POST", `/api/v1/program-cards/${c.id}/publish`, undefined, { success: `Kartu ${c.code} diterbitkan.`, onOk: () => { if (detail?.card.id === c.id) void open(c.id); } }); };
  const archive = async (c: Card) => { await a.run("POST", `/api/v1/program-cards/${c.id}/archive`, undefined, { success: `Kartu ${c.code} diarsipkan.`, onOk: () => { if (detail?.card.id === c.id) setDetail(null); } }); };

  return (
    <>
      <div className="notice info" role="status">
        <strong>Sumber harga/jadwal/link adalah JADWAL AKTIF</strong>, bukan kartu (D-25). Kartu berisi fakta, syarat, alur, dan jawaban cepat. Kartu <strong>belum dipakai AI</strong> — pemakaian oleh agent dibuat pada tahap berikutnya (Belum tersedia). Hanya versi <strong>terbit</strong> yang kelak boleh dipakai.
      </div>

      {canManage && (
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Impor kartu (.md)</h2>
          <p className="small muted">Format kartu pemilik (judul <code className="mono">{"# [KARTU PROGRAM] KODE — Nama"}</code>, baris <code className="mono">Kode program:</code>, <code className="mono">Tipe:</code>, <code className="mono">Aturan harga:</code>, <code className="mono">Versi … | Diperbarui … | Tinjau ulang …</code>). Metadata yang tidak jelas <strong>ditolak</strong>, tidak ditebak. Hasil impor selalu berupa <strong>draft</strong>; menerbitkan memerlukan izin terpisah.</p>
          <div className="row">
            <div><label htmlFor="kp-file">Berkas .md / .txt</label><input id="kp-file" type="file" accept=".md,.txt,text/markdown,text/plain" onChange={onFile} /></div>
            <div><label htmlFor="kp-name">Nama berkas</label><input id="kp-name" value={fileName} maxLength={200} onChange={(e) => setFileName(e.target.value)} placeholder="kartu-kpk.md" /></div>
          </div>
          <label htmlFor="kp-text">Isi kartu (tempel atau pilih berkas)</label>
          <textarea id="kp-text" rows={8} className="mono" value={text} maxLength={300000} onChange={(e) => { setText(e.target.value); setReport(null); }} />
          <Feedback error={a.error} ok={a.ok} />
          <p>
            <button type="button" className="secondary" disabled={a.pending || !text.trim()} onClick={() => void doImport(true)}>Periksa (tidak menyimpan)</button>{" "}
            <button type="button" disabled={a.pending || !text.trim() || !report || !report.ok || report.applied || report.conflicts.length > 0 || report.action === "tidak_berubah"} onClick={() => void doImport(false)}>Terapkan impor</button>
          </p>
          {report && !report.ok && <Notice kind="error"><strong>Kartu ditolak:</strong><ul>{report.errors.map((x) => <li key={x}>{x}</li>)}</ul></Notice>}
          {report && report.ok && (
            <>
              <Notice kind={report.conflicts.length > 0 ? "error" : report.applied ? "ok" : "info"}>
                <strong>{report.applied ? "Diterapkan: " : "Pratinjau: "}{AKSI[report.action] ?? report.action}</strong> — {report.card.code} · {report.card.name} · {TIPE[report.card.programType]}{report.card.priceRule ? ` · ${ATURAN[report.card.priceRule]}` : ""} · KODE jadwal: {report.card.codes.join(", ") || "—"} · versi sumber {report.card.sourceVersion ?? "—"} · tinjau ulang {report.card.reviewDueOn ?? "—"}
              </Notice>
              {report.conflicts.length > 0 && <Notice kind="error"><ul>{report.conflicts.map((x) => <li key={x}>{x}</li>)}</ul></Notice>}
              {report.warnings.length > 0 && <Notice kind="warn"><strong>Peringatan (tidak menghalangi):</strong><ul>{report.warnings.map((x) => <li key={x}>{x}</li>)}</ul></Notice>}
            </>
          )}
          <details style={{ marginTop: ".75rem" }}>
            <summary>Buat kartu manual (tanpa berkas)</summary>
            <form onSubmit={create} aria-label="Buat kartu manual">
              <div className="row">
                <div><label htmlFor="nk-code">Kode kartu</label><input id="nk-code" required value={nw.code} maxLength={40} onChange={(e) => setNw({ ...nw, code: e.target.value })} /></div>
                <div><label htmlFor="nk-name">Nama</label><input id="nk-name" required value={nw.name} maxLength={200} onChange={(e) => setNw({ ...nw, name: e.target.value })} /></div>
              </div>
              <div className="row">
                <div><label htmlFor="nk-type">Jenis</label><select id="nk-type" value={nw.programType} onChange={(e) => setNw({ ...nw, programType: e.target.value })}>{Object.entries(TIPE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
                <div><label htmlFor="nk-rule">Aturan harga</label><select id="nk-rule" value={nw.priceRule} onChange={(e) => setNw({ ...nw, priceRule: e.target.value })}><option value="">— belum dipilih —</option>{Object.entries(ATURAN).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
                <div><label htmlFor="nk-codes">KODE jadwal (pisahkan koma; kosong = kode kartu)</label><input id="nk-codes" value={nw.codes} onChange={(e) => setNw({ ...nw, codes: e.target.value })} /></div>
              </div>
              <button type="submit" disabled={a.pending}>Buat sebagai draft</button>
            </form>
          </details>
        </div>
      )}

      <div className="card tablewrap">
        <table>
          <thead><tr><th>Kode</th><th>Nama</th><th>Jenis · aturan harga</th><th>Versi sumber</th><th>Tinjau ulang</th><th>KODE jadwal</th><th>Jadwal (terbit/total)</th><th>Status</th><th /></tr></thead>
          <tbody>
            {items.length === 0 && <tr><td colSpan={9} className="muted">Belum ada kartu. Impor kartu dari pemilik di atas.</td></tr>}
            {items.map((c) => (
              <tr key={c.id}>
                <td><strong className="mono">{c.code}</strong> {c.isSample && <Badge kind="sample">CONTOH</Badge>}</td>
                <td>{c.name ?? <span className="muted">—</span>}</td>
                <td>{c.programType ? TIPE[c.programType] : "—"}{c.priceRule ? ` · ${ATURAN[c.priceRule]}` : ""}</td>
                <td>{c.sourceVersion ?? "—"} {c.placeholderCount > 0 && <Badge kind="warn">{c.placeholderCount}× [ISI]</Badge>}</td>
                <td>{c.reviewDueOn ?? "—"} {c.reviewOverdue && <Badge kind="warn">Lewat</Badge>}</td>
                <td className="mono">{c.codes.join(", ") || "—"}</td>
                <td>{c.batches.terbit}/{c.batches.total}</td>
                <td>
                  <Badge kind={c.status === "aktif" ? "ok" : c.status === "diarsipkan" ? "na" : "warn"}>{c.status === "aktif" ? "Aktif" : c.status === "diarsipkan" ? "Diarsipkan" : "Draft"}</Badge>{" "}
                  {c.publishedVersionNo && <span className="small muted">terbit v{c.publishedVersionNo}</span>} {c.draftVersionNo && <span className="small muted">draft v{c.draftVersionNo}</span>}
                </td>
                <td style={{ whiteSpace: "nowrap" }}>
                  <button type="button" className="secondary" onClick={() => void open(c.id)}>Buka</button>{" "}
                  {canPublish && c.draftVersionNo && c.status !== "diarsipkan" && <button type="button" disabled={a.pending} onClick={() => void publish(c)}>Terbitkan v{c.draftVersionNo}</button>}{" "}
                  {canPublish && c.status !== "diarsipkan" && <button type="button" className="secondary" disabled={a.pending} onClick={() => void archive(c)}>Arsipkan</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {detail && (
        <div className="card" aria-label={`Kartu ${detail.card.code}`}>
          <h2 style={{ marginTop: 0 }}>{detail.card.code} {detail.card.isSample && <Badge kind="sample">CONTOH</Badge>}</h2>
          <p className="small">KODE jadwal: <span className="mono">{detail.codes.join(", ") || "—"}</span> · Riwayat: {detail.history.map((h) => `v${h.versionNo} ${h.status}`).join(" · ")}</p>
          {detail.reviewOverdue && <Notice kind="warn">Tanggal tinjau ulang sudah lewat — kartu perlu ditinjau.</Notice>}
          {!(detail.draft ?? detail.published)?.requirements?.trim() && detail.card.status !== "diarsipkan" && (detail.draft ?? detail.published)?.programType !== "JOB_B2B" && <Notice kind="warn">Persyaratan untuk pelanggan belum diisi: bila pelanggan menanyakan persyaratan, AI tidak menjawab dan meneruskannya ke admin.</Notice>}
          {detail.publishProblems.length > 0 && <Notice kind="warn"><strong>Draft belum dapat diterbitkan:</strong><ul>{detail.publishProblems.map((x) => <li key={x}>{x}</li>)}</ul></Notice>}
          {canManage && detail.card.status !== "diarsipkan" ? (
            <form onSubmit={save} aria-label="Ubah draft kartu">
              <p className="small muted">{detail.draft ? `Mengubah draft v${detail.draft.versionNo}.` : `Menyimpan akan membuat draft baru dari versi terbit v${detail.published?.versionNo ?? "—"} (versi terbit tidak pernah diubah langsung).`}</p>
              <div className="row">
                <div><label htmlFor="dk-name">Nama</label><input id="dk-name" value={form.name} maxLength={200} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
                <div><label htmlFor="dk-type">Jenis</label><select id="dk-type" value={form.programType} onChange={(e) => setForm({ ...form, programType: e.target.value })}>{Object.entries(TIPE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
                <div><label htmlFor="dk-rule">Aturan harga</label><select id="dk-rule" value={form.priceRule} onChange={(e) => setForm({ ...form, priceRule: e.target.value })}><option value="">— belum dipilih —</option>{Object.entries(ATURAN).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
              </div>
              <div className="row">
                <div><label htmlFor="dk-ver">Versi kartu sumber</label><input id="dk-ver" value={form.sourceVersion} maxLength={60} onChange={(e) => setForm({ ...form, sourceVersion: e.target.value })} /></div>
                <div><label htmlFor="dk-rev">Tinjau ulang</label><input id="dk-rev" type="date" value={form.reviewDueOn} onChange={(e) => setForm({ ...form, reviewDueOn: e.target.value })} /></div>
              </div>
              <label htmlFor="dk-req">Persyaratan untuk pelanggan</label>
              <textarea id="dk-req" rows={5} value={form.requirements} maxLength={2000} aria-describedby="dk-req-help" onChange={(e) => setForm({ ...form, requirements: e.target.value })} />
              <p id="dk-req-help" className="small muted">Dikirim sistem APA ADANYA ke pelanggan saat AI diminta menyampaikan persyaratan (model tidak menulis persyaratan sendiri). Tulis hanya isi yang boleh dibaca pelanggan, bukan instruksi untuk AI. Kosong ⇒ pertanyaan persyaratan diteruskan ke admin (eskalasi &quot;di luar knowledge&quot;).</p>
              <label htmlFor="dk-text">Isi kartu (sumber versi)</label>
              <textarea id="dk-text" rows={16} className="mono" value={form.sourceText} maxLength={300000} onChange={(e) => setForm({ ...form, sourceText: e.target.value })} />
              <Feedback error={a.error} ok={a.ok} />
              <button type="submit" disabled={a.pending}>Simpan draft</button>
            </form>
          ) : (
            <details open><summary>Isi kartu (hanya baca)</summary><pre className="mono small" style={{ whiteSpace: "pre-wrap" }}>{(detail.draft ?? detail.published)?.sourceText ?? "(kosong)"}</pre></details>
          )}
          {detail.published && detail.draft && <details style={{ marginTop: ".5rem" }}><summary>Versi terbit v{detail.published.versionNo} (hanya baca)</summary><pre className="mono small" style={{ whiteSpace: "pre-wrap" }}>{detail.published.sourceText ?? "(kosong)"}</pre></details>}
        </div>
      )}
    </>
  );
}
