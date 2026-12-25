"use client";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { ESCALATION_REASONS, INTRO_DEFAULT, REASON_LABEL, eskalasiFromForm, eskalasiToForm, type AgentConfigV1, type EscalationReason } from "@/modules/ai-agents/config";
import { Badge, NotAvailable } from "./ui";
import { Icon } from "./icons";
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
const toForm = (c: AgentConfigV1) => ({ ...c, emojiText: c.emoji.diizinkan.join(" "), ...eskalasiToForm(c.eskalasi) });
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
    const { emojiText, team, pesan, ...c } = form;
    const eskalasi = eskalasiFromForm(team, pesan);
    const config = { ...c, contohBalasan: c.contohBalasan.map((x) => x.trim()).filter(Boolean), emoji: { mode: c.emoji.mode, diizinkan: emojiText.split(/\s+/).filter(Boolean) }, eskalasi };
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
          <form onSubmit={create} aria-label="Buat agent">
            <div className="row">
              <div><label htmlFor="ag-name" style={{ marginTop: 0 }}>Nama agent (data; dapat diganti)</label><input id="ag-name" required value={name} maxLength={80} placeholder="mis. Agent Admisi" onChange={(e) => setName(e.target.value)} /></div>
              <div className="auto" style={{ display: "flex", gap: ".5rem" }}>
                <button type="submit" disabled={a.pending}><Icon name="plus" />Buat sebagai draft</button>
                <button type="button" className="secondary" disabled={a.pending || isProduction} onClick={() => void samples()} title={isProduction ? "Tidak tersedia di production" : undefined}>Buat 3 agent CONTOH</button>
              </div>
            </div>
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
                <tr key={it.id} className={detail?.agent.id === it.id ? "selected" : undefined}>
                  <td><span style={{ display: "inline-flex", alignItems: "center", gap: ".55rem", flexWrap: "wrap" }}><span className="row-glyph"><Icon name="bot" /></span><strong>{it.name}</strong>{it.isSample && <Badge kind="sample">CONTOH</Badge>}</span></td>
                  <td><Badge dot kind={it.status === "aktif" ? "ok" : "na"}>{it.status === "aktif" ? "Aktif" : "Nonaktif"}</Badge></td>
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
        <div className="card" aria-label={`Agent ${detail.agent.name}`} style={{ background: "transparent", border: 0, boxShadow: "none", padding: 0 }}>
          <div className="agent-top">
            <div className="who">
              <span className="agent-glyph glyph"><Icon name="bot" /></span>
              <div>
                <h2 style={{ margin: 0, display: "flex", gap: ".45rem", alignItems: "center", flexWrap: "wrap" }}>{detail.agent.name} {detail.agent.isSample && <Badge kind="sample">CONTOH</Badge>} <Badge kind={detail.agent.status === "aktif" ? "ok" : "na"}>{detail.agent.status === "aktif" ? "Aktif" : "Nonaktif"}</Badge></h2>
                <p className="small muted" style={{ margin: ".15rem 0 0" }}>Riwayat: {detail.versions.map((v) => `v${v.versionNo} ${v.status}`).join(" · ")} · Channel: {detail.placements.map((p) => p.channelName).join(", ") || "—"}</p>
              </div>
            </div>
            <div style={{ display: "flex", gap: ".5rem", alignItems: "center", flexWrap: "wrap" }}>
              <span className="seg" aria-label="Versi yang ditampilkan"><span className={detail.draft ? "on" : ""}>{detail.draft ? `Draft v${detail.draft.versionNo}` : "Tanpa draft"}</span><span className={!detail.draft && detail.published ? "on" : ""}>{detail.published ? `Terbit v${detail.published.versionNo}` : "Belum terbit"}</span></span>
              {canManage && <button type="button" className="secondary" onClick={() => void rename()}>Ganti nama</button>}
              <button type="button" className="ghost" onClick={() => setDetail(null)} aria-label="Tutup editor agent">Tutup</button>
            </div>
          </div>
          {detail.draft?.kind === "legacy" && <Notice kind="warn"><strong>Konfigurasi masih teks hasil impor (Agent Spec).</strong> Isi form di bawah; teks mentah tidak pernah dikirim ke model. <details><summary>Lihat teks sumber (hanya baca)</summary><pre className="mono small" style={{ whiteSpace: "pre-wrap" }}>{detail.draft.legacy?.agentSpecMd}</pre></details></Notice>}
          {detail.publishProblems.length > 0 && <Notice kind="warn"><strong>Draft belum dapat diterbitkan:</strong><ul>{detail.publishProblems.map((x) => <li key={x}>{x}</li>)}</ul></Notice>}
          {detail.publishWarnings.length > 0 && <Notice kind="info"><strong>Catatan:</strong><ul>{detail.publishWarnings.map((x) => <li key={x}>{x}</li>)}</ul></Notice>}

          <div className="editor">
            <EditorNav items={[
              { id: "ag-pengaturan", label: "Pengaturan", icon: "settings", show: !!form && canManage },
              { id: "ag-spec", label: "Agent Spec", icon: "file", show: !!form && canManage },
              { id: "ag-eskalasi", label: "Eskalasi", icon: "route", show: !!form && canManage },
              { id: "ag-sumber", label: "Knowledge & Kartu", icon: "book", show: !!detail.draft && canManage },
              { id: "ag-terbit", label: "Terbitkan & riwayat", icon: "history", show: true },
            ]} future={[{ label: "Label otomatis", stage: 5 }, { label: "Auto Follow-up", stage: 6 }]} />
            <div style={{ minWidth: 0 }}>
              {form && canManage ? (
                <form onSubmit={saveDraft} aria-label="Konfigurasi agent">
                  <Section id="ag-pengaturan" icon="settings" title="Identitas & gaya" sub={detail.draft ? `Mengubah draft v${detail.draft.versionNo}.` : `Menyimpan membuat draft baru dari versi terbit v${detail.published?.versionNo}; versi terbit tidak pernah diubah langsung.`}>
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
                  </Section>
                  <Section id="ag-gerbang" icon="file" title="Gerbang nama + kota (D-48)" sub="Pelanggan baru ditanya nama dan kota lebih dulu. Teks dikirim KODE persis seperti ditulis di sini, bukan oleh model.">
                    <label htmlFor="cf-gerbang1">Teks permintaan ke-1</label>
                    <textarea id="cf-gerbang1" rows={2} maxLength={300} value={form.teksTanyaNamaKota} onChange={(e) => setF("teksTanyaNamaKota", e.target.value)} />
                    <label htmlFor="cf-gerbang2">Teks permintaan ke-2 (ulang)</label>
                    <textarea id="cf-gerbang2" rows={2} maxLength={300} value={form.teksTanyaNamaKotaUlang} onChange={(e) => setF("teksTanyaNamaKotaUlang", e.target.value)} />
                    <p className="small muted">Wajib terisi untuk diterbitkan: satu baris, berupa pertanyaan, tanpa angka, tautan, nominal, email, atau janji waktu. Dikecualikan dari batas gaya model tetapi tetap melewati penjaga akhir dan semua pemeriksaan sebelum kirim. Setelah 2 permintaan tanpa jawaban, pelanggan dijawab dengan sapaan &quot;Bapak/Ibu&quot;. Kosong = gerbang tidak aktif (versi lama). Pelanggan lama (riwayat &gt; 30 hari) tidak terkena gerbang.</p>
                  </Section>
                  <Section id="ag-spec" icon="file" title="Agent Spec" sub="Instruksi perilaku agent. Fakta program (harga, jadwal, link) tidak ditulis di sini — hanya dari Kartu Program/Jadwal Aktif.">
                    <label htmlFor="cf-instruksi">Instruksi</label>
                    <textarea id="cf-instruksi" rows={14} className="mono" value={form.instruksi} maxLength={20000} onChange={(e) => setF("instruksi", e.target.value)} />
                    <p className="small muted">Agent <strong>tidak boleh</strong> diinstruksikan menyangkal bahwa ia AI atau mengaku manusia (D-10); pertanyaan langsung &quot;ini bot?&quot; → eskalasi <code className="mono">tanya_identitas</code>.</p>
                    <h4 style={{ margin: "1rem 0 .25rem" }}>Contoh balasan ideal (opsional, maks. 5)</h4>
                    <p className="small muted">Contoh <strong>gaya</strong> dan nada yang Anda inginkan — bukan sumber fakta. Masuk ke prompt dan ikut berversi bersama konfigurasi ini. Tanpa tautan, nominal, nomor telepon/email, atau janji waktu. Kosong = tidak ada contoh.</p>
                    {form.contohBalasan.map((x, i) => (
                      <div key={i} className="row" style={{ alignItems: "flex-start" }}>
                        <div style={{ flex: 1 }}><label htmlFor={`cf-contoh-${i}`}>Contoh {i + 1}</label>
                          <textarea id={`cf-contoh-${i}`} rows={3} maxLength={400} value={x} onChange={(e) => setF("contohBalasan", form.contohBalasan.map((y, j) => (j === i ? e.target.value : y)))} /></div>
                        <button type="button" className="secondary" aria-label={`Hapus contoh ${i + 1}`} onClick={() => setF("contohBalasan", form.contohBalasan.filter((_, j) => j !== i))}>Hapus</button>
                      </div>
                    ))}
                    {form.contohBalasan.length < 5 && <button type="button" className="secondary" onClick={() => setF("contohBalasan", [...form.contohBalasan, ""])}>Tambah contoh</button>}
                  </Section>
                  <Section id="ag-eskalasi" icon="route" title="Handover & eskalasi" sub="Tim tujuan eskalasi per alasan. Ragu, gagal, atau ambigu → tidak mengirim, eskalasi ke admin.">
                    <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
                      <legend className="sr">Tim tujuan eskalasi per alasan</legend>
                      {ESCALATION_REASONS.map((r: EscalationReason) => (
                        <div key={r} className="row"><div><label htmlFor={`es-${r}`}>{REASON_LABEL[r]}</label>
                          <select id={`es-${r}`} value={form.team[r] ?? ""} onChange={(e) => setF("team", { ...form.team, [r]: e.target.value })}><option value="">{r === "default" ? "— pilih tim (wajib) —" : "— memakai bawaan —"}</option>{options.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
                          <label htmlFor={`es-pesan-${r}`} className="small muted">Pesan pengantar ke pelanggan (opsional; kosong = teks bawaan; penanda <code>{"{tim}"}</code> diganti nama tim; tanpa tautan, nominal, kontak, atau janji waktu)</label>
                          <input id={`es-pesan-${r}`} type="text" maxLength={300} placeholder={INTRO_DEFAULT[r]} value={form.pesan[r] ?? ""} onChange={(e) => setF("pesan", { ...form.pesan, [r]: e.target.value })} /></div></div>
                      ))}
                    </fieldset>
                  </Section>
                  <div className="savebar">
                    <span className="small muted">Perubahan Pengaturan, Agent Spec, dan Eskalasi disimpan bersama sebagai draft.</span>
                    <button type="submit" disabled={a.pending}>Simpan draft</button>
                  </div>
                </form>
              ) : <div className="section"><div className="sb"><p className="muted">Tidak ada konfigurasi untuk ditampilkan.</p></div></div>}

              {detail.draft && canManage && (
                <Section id="ag-sumber" icon="book" title={`Sumber yang dipilih agent ini (draft v${detail.draft.versionNo})`} sub="Dibaca hanya bila sumber juga mengizinkan agent ini (diatur di Kartu Program / Knowledge) dan sumbernya aktif. Versi terbit beku; perubahan di sini berlaku setelah draft diterbitkan.">
                  <h3 style={{ marginTop: ".6rem" }}>Kartu Program</h3>
                  <div className="src-list">
                    {options.cards.length === 0 && <p className="small muted">Belum ada Kartu Program.</p>}
                    {options.cards.map((c) => { const s = detail.draft!.sources.find((x) => x.id === c.id); return <label key={c.id} className="src-item"><input type="checkbox" checked={selCards.includes(c.id)} onChange={(e) => setSelCards(e.target.checked ? [...selCards, c.id] : selCards.filter((i) => i !== c.id))} /> <Icon name="card" /><span className="nm">{c.code}{c.status !== "aktif" && <span className="muted"> (belum aktif)</span>}</span>{s && (s.usable ? <Badge kind="ok">dapat dipakai</Badge> : <Badge kind="warn">belum dapat dipakai</Badge>)}</label>; })}
                  </div>
                  <h3 style={{ marginTop: ".9rem" }}>Knowledge</h3>
                  <div className="src-list">
                    {options.knowledge.filter((k) => k.scope === "shared" || k.ownerAgentId === detail.agent.id).map((k) => { const s = detail.draft!.sources.find((x) => x.id === k.id); return <label key={k.id} className="src-item"><input type="checkbox" checked={selKn.includes(k.id)} onChange={(e) => setSelKn(e.target.checked ? [...selKn, k.id] : selKn.filter((i) => i !== k.id))} /> <Icon name="book" /><span className="nm">{k.title}{k.scope === "agent" && <span className="muted"> (khusus agent ini)</span>}{k.status !== "aktif" && <span className="muted"> (belum aktif)</span>}</span>{s && (s.usable ? <Badge kind="ok">dapat dipakai</Badge> : <Badge kind="warn">belum dapat dipakai</Badge>)}</label>; })}
                  </div>
                  <div style={{ marginTop: ".8rem" }}><button type="button" disabled={a.pending} onClick={() => void saveSources()}>Simpan pilihan sumber</button></div>
                </Section>
              )}
              <Section id="ag-terbit" icon="history" title="Terbitkan & riwayat" sub="Versi terbit beku; perubahan selalu lewat draft baru.">
                {canPublish && detail.draft ? <p><button type="button" disabled={a.pending || detail.publishProblems.length > 0} onClick={() => void publish()}>Terbitkan v{detail.draft.versionNo}</button></p> : <p className="small muted">{detail.draft ? "Anda tidak berizin menerbitkan." : "Tidak ada draft untuk diterbitkan."}</p>}
                {detail.placementHistory.length > 0 ? <details><summary>Riwayat penempatan</summary><ul className="small">{detail.placementHistory.map((h) => <li key={h.assignedAt + h.channelName}>{h.channelName}: {fmt(h.assignedAt)} → {h.endedAt ? fmt(h.endedAt) : "sekarang"}</li>)}</ul></details> : <p className="small muted">Belum pernah ditempatkan di channel.</p>}
              </Section>
            </div>
          </div>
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

function Section({ id, icon, title, sub, children }: { id: string; icon: string; title: string; sub?: string; children: ReactNode }) {
  return (
    <section className="section" id={id} aria-labelledby={`${id}-t`}>
      <div className="sh"><span className="glyph"><Icon name={icon} /></span><div><strong id={`${id}-t`}>{title}</strong>{sub && <span>{sub}</span>}</div></div>
      <div className="sb">{children}</div>
    </section>
  );
}

/** Sub-navigasi editor: tautan ke bagian di halaman yang sama (semua bagian tetap ter-render), menyorot bagian yang sedang terlihat. */
function EditorNav({ items, future }: { items: { id: string; label: string; icon: string; show: boolean }[]; future: { label: string; stage: number }[] }) {
  const shown = items.filter((i) => i.show);
  const [on, setOn] = useState(shown[0]?.id ?? "");
  const key = shown.map((i) => i.id).join(",");
  useEffect(() => {
    const els = key.split(",").map((id) => document.getElementById(id)).filter((e): e is HTMLElement => !!e);
    if (els.length === 0 || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((entries) => { const v = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0]; if (v) setOn(v.target.id); }, { rootMargin: "-80px 0px -60% 0px" });
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  }, [key]);
  return (
    <nav className="editor-nav" aria-label="Bagian editor agent">
      {shown.map((i) => <a key={i.id} href={`#${i.id}`} className={on === i.id ? "on" : undefined} onClick={() => setOn(i.id)}><Icon name={i.icon} />{i.label}</a>)}
      {future.map((f) => <span key={f.label} className="na">{f.label} <NotAvailable stage={f.stage} /></span>)}
    </nav>
  );
}
