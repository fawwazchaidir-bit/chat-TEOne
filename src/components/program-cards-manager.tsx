"use client";
import { useRouter } from "next/navigation";
import { useState, type ChangeEvent, type FormEvent } from "react";
import { Badge } from "./ui";
import { AiUsageNotice } from "./ai-usage-notice";
import { agentIdsToSave, allowedAgentsLabel } from "./card-agent-access";
import { Feedback, Notice, describeError, useAction, useApi } from "./client";

type Card = {
  id: string; code: string; status: string; isSample: boolean; name: string | null; programType: string | null; priceRule: string | null; sourceVersion: string | null;
  reviewDueOn: string | null; reviewOverdue: boolean; placeholderCount: number; draftVersionNo: number | null; publishedVersionNo: number | null; codes: string[]; batches: { total: number; terbit: number };
  allowedAgents: { total: number; active: number };
};
type Agent = { id: string; name: string; status: string };
type Version = { id: string; versionNo: number; status: string; name: string | null; programType: string | null; priceRule: string | null; sourceVersion: string | null; reviewDueOn: string | null; sourceText: string | null; sourceName: string | null; requirements: string | null };
type Detail = { card: { id: string; code: string; status: string; isSample: boolean }; codes: string[]; draft: Version | null; published: Version | null; history: { id: string; versionNo: number; status: string; sourceVersion: string | null }[]; reviewOverdue: boolean; publishProblems: string[]; allowedAgentIds: string[] };
type Report =
  | { ok: false; errors: string[]; warnings: string[]; applied: false }
  | { ok: true; applied: boolean; action: string; conflicts: string[]; warnings: string[]; card: { code: string; name: string; programType: string; priceRule: string | null; codes: string[]; sourceVersion: string | null; reviewDueOn: string | null; placeholderCount: number } };

const TIPE: Record<string, string> = { TERJADWAL: "Terjadwal", SESUAI_PERMINTAAN: "Sesuai permintaan", JOB_B2B: "Job 2 (B2B)" };
const ATURAN: Record<string, string> = { LANGSUNG: "Harga langsung", GERBANG_SYARAT: "Gerbang syarat", TANPA_HARGA: "Tanpa harga" };
const AKSI: Record<string, string> = { kartu_baru: "Kartu baru (disimpan sebagai draft)", draft_diperbarui: "Draft yang ada diperbarui", versi_baru: "Versi baru (draft)", tidak_berubah: "Tidak ada perubahan" };

export function ProgramCardsManager({ items, agents, canManage, canPublish, aiAnswersOn }: { items: Card[]; agents: Agent[]; canManage: boolean; canPublish: boolean; aiAnswersOn: boolean }) {
  const a = useAction();
  const ac = useAction(); // umpan balik izin agent terpisah dari impor/draft (satu pesan per bagian)
  const router = useRouter();
  const api = useApi();
  const [text, setText] = useState("");
  const [fileName, setFileName] = useState("");
  const [report, setReport] = useState<Report | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [loaded, setLoaded] = useState<string[]>([]); // izin agent yang diketahui layar saat detail dimuat (dasar diff simpan)
  const [checked, setChecked] = useState<string[]>([]); // centang di layar; awalnya HANYA dari allowedAgentIds server (tidak ada izin otomatis)
  const [accessInfo, setAccessInfo] = useState<string | null>(null);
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
  /** `keepAccess`: muat ulang isi kartu TANPA membuang centang izin agent yang belum disimpan (mis. sesudah simpan draft atau terbit). */
  const open = async (id: string, keepAccess = false) => {
    const r = await api<Detail>("GET", `/api/v1/program-cards/${id}`);
    if (!r.ok) { a.setError(r.error.message); return; }
    setDetail(r.data);
    if (!keepAccess || detail?.card.id !== id) { setLoaded(r.data.allowedAgentIds); setChecked(r.data.allowedAgentIds); ac.setError(null); ac.setOk(null); setAccessInfo(null); }
    const v = r.data.draft ?? r.data.published;
    setForm({ name: v?.name ?? "", programType: v?.programType ?? "TERJADWAL", priceRule: v?.priceRule ?? "", reviewDueOn: v?.reviewDueOn ?? "", sourceVersion: v?.sourceVersion ?? "", sourceText: v?.sourceText ?? "", requirements: v?.requirements ?? "" });
  };
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    await a.run("PATCH", `/api/v1/program-cards/${detail.card.id}`, { name: form.name, programType: form.programType, priceRule: form.priceRule || null, reviewDueOn: form.reviewDueOn || null, sourceVersion: form.sourceVersion || null, sourceText: form.sourceText, requirements: form.requirements.trim() || null }, { success: "Draft disimpan.", onOk: () => void open(detail.card.id, true) });
  };
  const create = async (e: FormEvent) => {
    e.preventDefault();
    await a.run("POST", "/api/v1/program-cards", { code: nw.code, name: nw.name, programType: nw.programType, priceRule: nw.priceRule || null, ...(nw.codes.trim() ? { codes: nw.codes.split(",").map((x) => x.trim()).filter(Boolean) } : {}) }, { success: "Kartu dibuat sebagai draft.", onOk: () => setNw({ code: "", name: "", programType: "TERJADWAL", priceRule: "", codes: "" }) });
  };
  /**
   * Simpan izin agent = simpan DIFF terhadap keadaan server TERBARU, bukan mengganti buta (API mengganti SELURUH daftar): (1) baca detail segar, (2) `agentIdsToSave`
   * (izin agent yang tidak tampil, mis. agent tidak dimuat, dan izin yang ditambah orang lain sejak halaman dibuka tidak ikut terhapus), (3) PUT hanya bila ada perubahan.
   * Server tetap penjaga (izin terbit, kartu diarsipkan, agent tak dikenal): kontrol yang dinonaktifkan di layar bukan pengaman.
   */
  const saveAgents = async () => {
    if (!detail) return;
    ac.setError(null); ac.setOk(null); setAccessInfo(null);
    const r = await api<Detail>("GET", `/api/v1/program-cards/${detail.card.id}`);
    if (!r.ok) { ac.setError(describeError(r.error)); return; }
    const current = r.data.allowedAgentIds;
    const next = agentIdsToSave({ loaded, checked, current, shown: agents.map((x) => x.id) });
    if (next.length === current.length && next.every((id) => current.includes(id))) {
      setLoaded(current); setChecked(current);
      setAccessInfo("Tidak ada perubahan izin.");
      return;
    }
    if (next.length > 50) { ac.setError(`Izin melebihi batas: ${next.length} agent (maksimum 50 agent per kartu).`); return; }
    // Sesudah PUT, keadaan server = `agentIds` yang dikembalikan. JANGAN memanggil `open()` di sini: `open()` mengosongkan pesan sukses (tampil sekejap lalu hilang) dan membuang isian draft yang belum disimpan.
    const res = await ac.run<{ agentIds: string[] }>("PUT", `/api/v1/program-cards/${detail.card.id}/agents`, { agentIds: next }, { success: "Izin agent disimpan.", onOk: (d) => { setLoaded(d.agentIds); setChecked(d.agentIds); } });
    if (!res.ok && (res.status === 400 || res.status === 404 || res.status === 409)) {
      // Keadaan server berubah sejak layar dibuka (mis. kartu diarsipkan atau agent dihapus orang lain): muat ulang detail (centang, status kartu) dan daftar supaya layar tidak usang; galat asal tetap tampil (open() mengosongkannya).
      const pesan = describeError(res.error);
      await open(detail.card.id);
      ac.setError(pesan);
      router.refresh();
    }
  };
  const publish = async (c: Card) => { await a.run("POST", `/api/v1/program-cards/${c.id}/publish`, undefined, { success: `Kartu ${c.code} diterbitkan.`, onOk: () => { if (detail?.card.id === c.id) void open(c.id, true); } }); };
  const archive = async (c: Card) => { await a.run("POST", `/api/v1/program-cards/${c.id}/archive`, undefined, { success: `Kartu ${c.code} diarsipkan.`, onOk: () => { if (detail?.card.id === c.id) setDetail(null); } }); };

  const shownIds = agents.map((x) => x.id);
  const statusOf = new Map(agents.map((x) => [x.id, x.status]));
  const hiddenAllowed = loaded.filter((id) => !statusOf.has(id)).length; // izin untuk agent yang tidak ada di daftar tampil
  const allLoadedInactive = loaded.length > 0 && loaded.every((id) => statusOf.has(id) && statusOf.get(id) !== "aktif");
  const accessDirty = shownIds.some((id) => checked.includes(id) !== loaded.includes(id));

  return (
    <>
      <AiUsageNotice page="kartu-program" aiAnswersOn={aiAnswersOn} />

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
          <thead><tr><th>Kode</th><th>Nama</th><th>Jenis · aturan harga</th><th>Versi sumber</th><th>Tinjau ulang</th><th>KODE jadwal</th><th>Agent diizinkan</th><th>Jadwal (terbit/total)</th><th>Status</th><th /></tr></thead>
          <tbody>
            {items.length === 0 && <tr><td colSpan={10} className="muted">Belum ada kartu. Impor kartu dari pemilik di atas.</td></tr>}
            {items.map((c) => (
              <tr key={c.id}>
                <td><strong className="mono">{c.code}</strong> {c.isSample && <Badge kind="sample">CONTOH</Badge>}</td>
                <td>{c.name ?? <span className="muted">—</span>}</td>
                <td>{c.programType ? TIPE[c.programType] : "—"}{c.priceRule ? ` · ${ATURAN[c.priceRule]}` : ""}</td>
                <td>{c.sourceVersion ?? "—"} {c.placeholderCount > 0 && <Badge kind="warn">{c.placeholderCount}× [ISI]</Badge>}</td>
                <td>{c.reviewDueOn ?? "—"} {c.reviewOverdue && <Badge kind="warn">Lewat</Badge>}</td>
                <td className="mono">{c.codes.join(", ") || "—"}</td>
                <td><AllowedCell a={c.allowedAgents} archived={c.status === "diarsipkan"} /></td>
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

          <fieldset style={{ marginTop: ".75rem" }} aria-describedby="ca-help">
            <legend>Agent yang diizinkan memakai kartu ini</legend>
            {agents.length === 0 && <p className="small muted">Belum ada agent. Buat agent di halaman AI Agents.</p>}
            {agents.map((x) => (
              <label key={x.id} style={{ display: "block" }}><input type="checkbox" disabled={!canPublish || detail.card.status === "diarsipkan" || ac.pending} checked={checked.includes(x.id)} onChange={(e) => { ac.setOk(null); ac.setError(null); setAccessInfo(null); setChecked((cur) => (e.target.checked ? [...cur.filter((i) => i !== x.id), x.id] : cur.filter((i) => i !== x.id))); }} /> {x.name}{x.status !== "aktif" && <span className="muted"> (nonaktif)</span>}</label>
            ))}
            {hiddenAllowed > 0 && <p className="small muted">{hiddenAllowed} izin untuk agent yang tidak tampil di daftar ini dipertahankan dan tidak diubah oleh tombol simpan.</p>}
            <p id="ca-help" className="small muted">Izin ini baru berlaku bila versi terbit agent juga memilih kartu ini (pilihan agent dibuat di halaman AI Agents, bagian sumber yang dipilih agent). Izin tidak diberikan otomatis oleh layar ini: kartu baru dan kartu hasil impor lewat layar dimulai tanpa izin.</p>
            {detail.card.status !== "diarsipkan" && loaded.length === 0 && <Notice kind="warn">Belum ada agent yang diizinkan, jadi kartu ini tidak dipakai AI.</Notice>}
            {detail.card.status !== "diarsipkan" && loaded.length > 0 && allLoadedInactive && <Notice kind="warn">Semua agent yang diizinkan nonaktif, jadi kartu ini tidak dipakai AI.</Notice>}
            {detail.card.status !== "diarsipkan" && !detail.published && <Notice kind="info">Kartu belum punya versi terbit, jadi tidak dipakai AI walau diizinkan.</Notice>}
            {accessDirty && <p className="small muted" role="status">Ada perubahan centang yang belum disimpan.</p>}
            <Feedback error={ac.error} ok={ac.ok} />
            {accessInfo && <Notice kind="info">{accessInfo}</Notice>}
            {detail.card.status === "diarsipkan"
              ? <p className="small muted">Kartu diarsipkan: izin agent tidak dapat diubah.</p>
              : canPublish
                ? <><button type="button" disabled={ac.pending} onClick={() => void saveAgents()}>Simpan izin agent</button><p className="small muted">Bila orang lain mengubah izin kartu ini pada saat yang sama, periksa daftar sesudah menyimpan.</p></>
                : <p className="small muted">Mengubah izin agent memerlukan izin “Terbitkan Kartu Program”.</p>}
          </fieldset>
        </div>
      )}
    </>
  );
}

/** Kolom "Agent diizinkan": nol izin dan izin yang hanya pada agent nonaktif diberi penanda jelas (syarat sisi kartu belum terpenuhi ⇒ tidak dipakai AI). */
function AllowedCell({ a, archived }: { a: { total: number; active: number }; archived: boolean }) {
  const l = allowedAgentsLabel(a, archived);
  if (l.kind === "arsip") return <span className="muted">{l.text}</span>;
  if (l.kind === "ada") return <>{l.text}</>;
  return <><Badge kind="warn">Tidak dipakai AI</Badge><div className="small muted">{l.text}</div></>;
}
