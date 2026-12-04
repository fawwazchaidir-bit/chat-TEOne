"use client";
import { useState, type FormEvent } from "react";
import { ESCALATION_REASONS, REASON_LABEL, type AgentConfigV1, type EscalationReason } from "@/modules/ai-agents/config";
import { Badge } from "./ui";
import { Feedback, Notice, useAction, useApi } from "./client";

type Item = { id: string; name: string; status: string; isSample: boolean; publishedVersionNo: number | null; draftVersionNo: number | null; configKind: string; channels: { id: string; name: string }[] };
type Options = {
  channels: { id: string; name: string; isOperational: boolean; currentAgentId: string | null; since: string | null }[]; placeableAgents: { id: string; name: string }[];
  teams: { id: string; name: string }[]; cards: { id: string; code: string; status: string }[]; knowledge: { id: string; title: string; scope: string; ownerAgentId: string | null; status: string }[];
};
type Src = { type: "kartu" | "knowledge"; id: string; label: string; allowed: boolean; usable: boolean };
type Detail = {
  agent: { id: string; name: string; status: string; isSample: boolean };
  versions: { versionNo: number; status: string; changeNote: string | null; configKind: string; publishedAt: string | null }[];
  draft: { versionNo: number; kind: string; config: AgentConfigV1; legacy: { agentSpecMd: string } | null; issues: string[]; sources: Src[] } | null;
  published: { versionNo: number; config: AgentConfigV1; sources: Src[] } | null;
  editBaseSha: string | null; publishProblems: string[]; publishWarnings: string[];
  placements: { channelId: string; channelName: string }[]; placementHistory: { channelName: string; assignedAt: string; endedAt: string | null }[];
};

const fmt = (s: string) => new Date(s).toLocaleString("id-ID", { timeZone: "Asia/Jakarta", dateStyle: "medium", timeStyle: "short" });
const toForm = (c: AgentConfigV1) => ({ ...c, emojiText: c.emoji.diizinkan.join(" "), team: Object.fromEntries(c.eskalasi.map((e) => [e.alasan, e.timId ?? ""])) as Record<string, string> });
type Form = ReturnType<typeof toForm>;

export function AiAgentsManager({ items, options, canView, canManage, canPublish, isProduction }: { items: Item[]; options: Options; canView: boolean; canManage: boolean; canPublish: boolean; isProduction: boolean }) {
  const a = useAction();
  const api = useApi();
  const [name, setName] = useState("");
  const [detail, setDetail] = useState<Detail | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [selCards, setSelCards] = useState<string[]>([]);
  const [selKn, setSelKn] = useState<string[]>([]);
  const [pick, setPick] = useState<Record<string, string>>({});

  const open = async (id: string) => {
    const r = await api<Detail>("GET", `/api/v1/ai-agents/${id}`);
    if (!r.ok) { a.setError(r.error.message); return; }
    setDetail(r.data);
    const shown = r.data.draft ?? r.data.published;
    setForm(shown ? toForm(shown.config) : null);
    setSelCards(shown?.sources.filter((s) => s.type === "kartu").map((s) => s.id) ?? []);
    setSelKn(shown?.sources.filter((s) => s.type === "knowledge").map((s) => s.id) ?? []);
  };
  const reload = (id: string) => () => void open(id);
  const create = async (e: FormEvent) => { e.preventDefault(); await a.run<{ id: string }>("POST", "/api/v1/ai-agents", { name }, { success: "Agent dibuat (draft v1).", onOk: (d) => { setName(""); void open(d.id); } }); };
  const samples = async () => { await a.run<{ created: string[]; skipped: string[] }>("POST", "/api/v1/ai-agent-samples", undefined, { onOk: (d) => a.setOk(d.created.length ? `Dibuat: ${d.created.join(", ")}.` : "Agent CONTOH sudah ada.") }); };
  const setStatus = async (it: { id: string; name: string }, status: "aktif" | "nonaktif") => { await a.run("PATCH", `/api/v1/ai-agents/${it.id}`, { status }, { success: status === "aktif" ? `${it.name} diaktifkan.` : `${it.name} dinonaktifkan.`, onOk: reload(it.id) }); };
  const remove = async (it: { id: string; name: string }) => { if (!window.confirm(`Hapus agent "${it.name}"? Hanya agent yang belum pernah diterbitkan/ditempatkan yang dapat dihapus.`)) return; await a.run("DELETE", `/api/v1/ai-agents/${it.id}`, undefined, { success: `${it.name} dihapus.`, onOk: () => setDetail(null) }); };
  const rename = async () => { if (!detail) return; const n = window.prompt("Nama baru agent:", detail.agent.name); if (n && n !== detail.agent.name) await a.run("PATCH", `/api/v1/ai-agents/${detail.agent.id}`, { name: n }, { success: "Nama diganti.", onOk: reload(detail.agent.id) }); };
  const saveDraft = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail || !form) return;
    const { emojiText, team, ...c } = form;
    const eskalasi = ESCALATION_REASONS.filter((r) => team[r] !== undefined && (r === "default" || team[r])).map((r) => ({ alasan: r, timId: team[r] || null }));
    const config = { ...c, emoji: { mode: c.emoji.mode, diizinkan: emojiText.split(/\s+/).filter(Boolean) }, eskalasi };
    await a.run("PUT", `/api/v1/ai-agents/${detail.agent.id}/draft`, { config, baseSha: detail.editBaseSha }, { success: "Konfigurasi disimpan sebagai draft.", onOk: reload(detail.agent.id) });
  };
  const saveSources = async () => { if (detail) await a.run("PUT", `/api/v1/ai-agents/${detail.agent.id}/sources`, { programCardIds: selCards, knowledgeSourceIds: selKn }, { success: "Pilihan sumber disimpan.", onOk: reload(detail.agent.id) }); };
  const publish = async () => { if (detail) await a.run<{ versionNo: number }>("POST", `/api/v1/ai-agents/${detail.agent.id}/publish`, undefined, { success: "Versi diterbitkan.", onOk: reload(detail.agent.id) }); };
  const place = async (channelId: string, agentId: string | null) => { await a.run("PUT", "/api/v1/ai-agent-placements", { channelId, agentId }, { success: agentId ? "Penempatan disimpan." : "Penempatan diakhiri." }); };
  const setF = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => (f ? { ...f, [k]: v } : f));

  return (
    <>
      <div className="notice info" role="status">
        <strong>Agent belum menjawab pelanggan</strong> (<Badge kind="na">Belum tersedia</Badge> — pipeline jawab dibuat pada Minggu 3). Halaman ini mengatur agent, sumber yang boleh dibaca, dan penempatannya. Sumber dibaca hanya bila <strong>dua pihak setuju</strong>: versi agent <em>memilih</em> sumber dan sumber <em>mengizinkan</em> agent. Harga, jadwal, dan link hanya dari Kartu Program/Jadwal Aktif.
      </div>

      <Feedback error={a.error} ok={a.ok} />
      {canManage && (
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Buat agent</h2>
          <form onSubmit={create} aria-label="Buat agent">
            <div className="row"><div><label htmlFor="ag-name">Nama agent (data; dapat diganti)</label><input id="ag-name" required value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></div></div>
            <button type="submit" disabled={a.pending}>Buat sebagai draft</button>{" "}
            <button type="button" className="secondary" disabled={a.pending || isProduction} onClick={() => void samples()} title={isProduction ? "Tidak tersedia di production" : undefined}>Buat 3 agent CONTOH</button>
          </form>
        </div>
      )}

      {canView && (
        <div className="card tablewrap">
          <table>
            <thead><tr><th>Nama</th><th>Status</th><th>Versi</th><th>Channel</th><th>Konfigurasi</th><th /></tr></thead>
            <tbody>
              {items.length === 0 && <tr><td colSpan={6} className="muted">Belum ada agent.</td></tr>}
              {items.map((it) => (
                <tr key={it.id}>
                  <td><strong>{it.name}</strong> {it.isSample && <Badge kind="sample">CONTOH</Badge>}</td>
                  <td><Badge kind={it.status === "aktif" ? "ok" : "na"}>{it.status === "aktif" ? "Aktif" : "Nonaktif"}</Badge></td>
                  <td className="small">{it.publishedVersionNo ? `terbit v${it.publishedVersionNo}` : "belum terbit"} {it.draftVersionNo && <span className="muted">· draft v{it.draftVersionNo}</span>}</td>
                  <td className="small">{it.channels.map((c) => c.name).join(", ") || "—"}</td>
                  <td className="small">{it.configKind === "legacy" ? <Badge kind="warn">Teks impor (lengkapi form)</Badge> : it.configKind === "v1" ? "Terstruktur" : <Badge kind="warn">Belum diisi</Badge>}</td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    <button type="button" className="secondary" onClick={() => void open(it.id)}>Buka</button>{" "}
                    {canManage && (it.status === "aktif" ? <button type="button" className="secondary" disabled={a.pending} onClick={() => void setStatus(it, "nonaktif")}>Nonaktifkan</button> : <button type="button" className="secondary" disabled={a.pending} onClick={() => void setStatus(it, "aktif")}>Aktifkan</button>)}{" "}
                    {canManage && <button type="button" className="secondary" disabled={a.pending} onClick={() => void remove(it)}>Hapus</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {detail && (
        <div className="card" aria-label={`Agent ${detail.agent.name}`}>
          <h2 style={{ marginTop: 0 }}>{detail.agent.name} {detail.agent.isSample && <Badge kind="sample">CONTOH</Badge>} {canManage && <button type="button" className="secondary" onClick={() => void rename()}>Ganti nama</button>}</h2>
          <p className="small">Riwayat: {detail.versions.map((v) => `v${v.versionNo} ${v.status}`).join(" · ")} · Channel: {detail.placements.map((p) => p.channelName).join(", ") || "—"}</p>
          {detail.draft?.kind === "legacy" && <Notice kind="warn"><strong>Konfigurasi masih teks hasil impor (Agent Spec).</strong> Isi form di bawah; teks mentah tidak pernah dikirim ke model. <details><summary>Lihat teks sumber (hanya baca)</summary><pre className="mono small" style={{ whiteSpace: "pre-wrap" }}>{detail.draft.legacy?.agentSpecMd}</pre></details></Notice>}
          {detail.publishProblems.length > 0 && <Notice kind="warn"><strong>Draft belum dapat diterbitkan:</strong><ul>{detail.publishProblems.map((x) => <li key={x}>{x}</li>)}</ul></Notice>}
          {detail.publishWarnings.length > 0 && <Notice kind="info"><strong>Catatan:</strong><ul>{detail.publishWarnings.map((x) => <li key={x}>{x}</li>)}</ul></Notice>}

          {form && canManage ? (
            <form onSubmit={saveDraft} aria-label="Konfigurasi agent">
              <p className="small muted">{detail.draft ? `Mengubah draft v${detail.draft.versionNo}.` : `Menyimpan membuat draft baru dari versi terbit v${detail.published?.versionNo}; versi terbit tidak pernah diubah langsung.`}</p>
              <div className="row">
                <div><label htmlFor="cf-peran">Peran</label><input id="cf-peran" value={form.peran} maxLength={600} onChange={(e) => setF("peran", e.target.value)} /></div>
                <div><label htmlFor="cf-identitas">Identitas</label><input id="cf-identitas" value={form.identitas} maxLength={600} onChange={(e) => setF("identitas", e.target.value)} /></div>
              </div>
              <div className="row">
                <div><label htmlFor="cf-bahasa">Bahasa</label><input id="cf-bahasa" value={form.bahasa} maxLength={60} onChange={(e) => setF("bahasa", e.target.value)} /></div>
                <div><label htmlFor="cf-nada">Gaya / nada</label><input id="cf-nada" value={form.nada} maxLength={400} onChange={(e) => setF("nada", e.target.value)} /></div>
                <div><label htmlFor="cf-sapaan">Sapaan</label><input id="cf-sapaan" value={form.sapaan} maxLength={200} onChange={(e) => setF("sapaan", e.target.value)} /></div>
              </div>
              <div className="row">
                <div><label htmlFor="cf-model">Model (opsional; kosong = bawaan lingkungan)</label><input id="cf-model" value={form.model} maxLength={120} placeholder="vendor/nama-model" onChange={(e) => setF("model", e.target.value)} /></div>
              </div>
              <div className="row">
                <div><label htmlFor="cf-emoji-mode">Emoji</label><select id="cf-emoji-mode" value={form.emoji.mode} onChange={(e) => setF("emoji", { ...form.emoji, mode: e.target.value as "tidak" | "terbatas" })}><option value="terbatas">Terbatas pada daftar</option><option value="tidak">Tidak memakai emoji</option></select></div>
                <div><label htmlFor="cf-emoji">Emoji yang diizinkan (pisahkan spasi)</label><input id="cf-emoji" value={form.emojiText} onChange={(e) => setF("emojiText", e.target.value)} /></div>
              </div>
              <div className="row">
                <div><label htmlFor="cf-kal">Maks kalimat</label><input id="cf-kal" type="number" min={1} max={20} value={form.batasGaya.maksKalimat} onChange={(e) => setF("batasGaya", { ...form.batasGaya, maksKalimat: Number(e.target.value) })} /></div>
                <div><label htmlFor="cf-kata">Maks kata / kalimat</label><input id="cf-kata" type="number" min={3} max={100} value={form.batasGaya.maksKataPerKalimat} onChange={(e) => setF("batasGaya", { ...form.batasGaya, maksKataPerKalimat: Number(e.target.value) })} /></div>
                <div><label htmlFor="cf-tanya">Maks pertanyaan</label><input id="cf-tanya" type="number" min={0} max={5} value={form.batasGaya.maksPertanyaan} onChange={(e) => setF("batasGaya", { ...form.batasGaya, maksPertanyaan: Number(e.target.value) })} /></div>
              </div>
              <label htmlFor="cf-alamat">Alamat kantor resmi (opsional)</label>
              <input id="cf-alamat" value={form.alamatKantor} maxLength={300} placeholder="Kosong = alamat tidak diberikan, pertanyaan alamat dieskalasi" onChange={(e) => setF("alamatKantor", e.target.value)} />
              <p className="small muted">Disisipkan <strong>sistem</strong> persis seperti ditulis di sini saat pelanggan menanyakan alamat; model tidak menerima atau menulis alamat. Tanpa URL, email, atau nominal Rp.</p>
              <label htmlFor="cf-instruksi">Instruksi</label>
              <textarea id="cf-instruksi" rows={10} className="mono" value={form.instruksi} maxLength={20000} onChange={(e) => setF("instruksi", e.target.value)} />
              <p className="small muted">Agent <strong>tidak boleh</strong> diinstruksikan menyangkal bahwa ia AI atau mengaku manusia (D-10); pertanyaan langsung "ini bot?" → eskalasi <code className="mono">tanya_identitas</code>.</p>
              <fieldset>
                <legend>Tim tujuan eskalasi per alasan</legend>
                {ESCALATION_REASONS.map((r: EscalationReason) => (
                  <div key={r} className="row"><div><label htmlFor={`es-${r}`}>{REASON_LABEL[r]}</label>
                    <select id={`es-${r}`} value={form.team[r] ?? ""} onChange={(e) => setF("team", { ...form.team, [r]: e.target.value })}><option value="">{r === "default" ? "— pilih tim (wajib) —" : "— memakai bawaan —"}</option>{options.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div></div>
                ))}
              </fieldset>
                <button type="submit" disabled={a.pending}>Simpan draft</button>
            </form>
          ) : <p className="muted">Tidak ada konfigurasi untuk ditampilkan.</p>}

          {detail.draft && canManage && (
            <fieldset style={{ marginTop: ".75rem" }}>
              <legend>Sumber yang dipilih agent ini (draft v{detail.draft.versionNo})</legend>
              <p className="small muted">Dibaca hanya bila sumber juga <em>mengizinkan</em> agent ini (diatur di Kartu Program / Knowledge) dan sumbernya aktif. Versi terbit beku; perubahan di sini berlaku setelah draft diterbitkan.</p>
              <strong>Kartu Program</strong>
              {options.cards.map((c) => { const s = detail.draft!.sources.find((x) => x.id === c.id); return <label key={c.id} style={{ display: "block" }}><input type="checkbox" checked={selCards.includes(c.id)} onChange={(e) => setSelCards(e.target.checked ? [...selCards, c.id] : selCards.filter((i) => i !== c.id))} /> {c.code}{c.status !== "aktif" && <span className="muted"> (belum aktif)</span>}{s && (s.usable ? <Badge kind="ok">dapat dipakai</Badge> : <Badge kind="warn">belum dapat dipakai</Badge>)}</label>; })}
              <strong>Knowledge</strong>
              {options.knowledge.filter((k) => k.scope === "shared" || k.ownerAgentId === detail.agent.id).map((k) => { const s = detail.draft!.sources.find((x) => x.id === k.id); return <label key={k.id} style={{ display: "block" }}><input type="checkbox" checked={selKn.includes(k.id)} onChange={(e) => setSelKn(e.target.checked ? [...selKn, k.id] : selKn.filter((i) => i !== k.id))} /> {k.title}{k.scope === "agent" && <span className="muted"> (khusus agent ini)</span>}{k.status !== "aktif" && <span className="muted"> (belum aktif)</span>}{s && (s.usable ? <Badge kind="ok">dapat dipakai</Badge> : <Badge kind="warn">belum dapat dipakai</Badge>)}</label>; })}
              <button type="button" disabled={a.pending} onClick={() => void saveSources()}>Simpan pilihan sumber</button>
            </fieldset>
          )}
          {canPublish && detail.draft && <p><button type="button" disabled={a.pending || detail.publishProblems.length > 0} onClick={() => void publish()}>Terbitkan v{detail.draft.versionNo}</button></p>}
          {detail.placementHistory.length > 0 && <details><summary>Riwayat penempatan</summary><ul className="small">{detail.placementHistory.map((h) => <li key={h.assignedAt + h.channelName}>{h.channelName}: {fmt(h.assignedAt)} → {h.endedAt ? fmt(h.endedAt) : "sekarang"}</li>)}</ul></details>}
        </div>
      )}

      {options.channels.length > 0 && (
        <div className="card tablewrap">
          <h2 style={{ marginTop: 0 }}>Penempatan per channel</h2>
          <p className="small muted">Satu channel hanya punya satu agent aktif. Mengganti agent <strong>tidak</strong> mengubah status AI percakapan (yang Off tetap Off). Channel operasional (Admisi/Hotline) tidak dapat diatur sebelum Tahap 9.</p>
          <table>
            <thead><tr><th>Channel</th><th>Agent sekarang</th><th>Sejak</th><th /></tr></thead>
            <tbody>
              {options.channels.map((c) => (
                <tr key={c.id}>
                  <td>{c.name} {c.isOperational && <Badge kind="na">Operasional</Badge>}</td>
                  <td>{options.placeableAgents.find((x) => x.id === c.currentAgentId)?.name ?? (c.currentAgentId ? "(agent nonaktif/baru diganti)" : "—")}</td>
                  <td className="small">{c.since ? fmt(c.since) : "—"}</td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    {c.isOperational ? <span className="muted small">Tidak dapat diatur</span> : (
                      <>
                        <select aria-label={`Agent untuk ${c.name}`} value={pick[c.id] ?? ""} onChange={(e) => setPick({ ...pick, [c.id]: e.target.value })}><option value="">— pilih agent —</option>{options.placeableAgents.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>{" "}
                        <button type="button" disabled={a.pending || !pick[c.id]} onClick={() => void place(c.id, pick[c.id]!)}>Tempatkan</button>{" "}
                        {c.currentAgentId && <button type="button" className="secondary" disabled={a.pending} onClick={() => void place(c.id, null)}>Akhiri</button>}
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
