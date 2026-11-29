"use client";
/**
 * Label & aturan otomatis (Tahap 5). Keputusan izin ada di SERVER; prop `can*` hanya menentukan tombol yang tampil.
 * Penanda jujur: pencocokan literal (tidak memahami penyangkalan), kondisi berbasis AI dan pemilihan agent "Belum tersedia", D-17 = ASUMSI.
 */
import { useCallback, useState, type FormEvent } from "react";
import { Badge, NotAvailable } from "./ui";
import { Feedback, Notice, describeError, useAction, useApi } from "./client";
import { LabelChip } from "./chat-label-pipeline";

export type LabelRow = { id: string; name: string; color: string; description: string | null; status: "aktif" | "arsip"; isSample: boolean; usage?: { activeRules: number; rules: number; conversations: number } };
export type RuleRow = { id: string; name: string; labelId: string; labelName: string; labelColor: string; labelArchived: boolean; channelId: string | null; channelName: string | null; agentId: string | null; agentName: string | null; phrases: string[]; matchMode: "any" | "all"; runWhenAiOff: boolean; status: "aktif" | "nonaktif"; activatedAt: string | null; version: number };
export type RunRow = { id: string; status: string; statusLabel: string; reason: string | null; channelName: string; at: string; outcome: { ruleName: string; version: number; result: string; reason: string }[]; canReprocess: boolean };
type Sim = { ruleId: string | null; ruleName: string | null; verdict: "cocok" | "tidak_cocok" | "perlu_ditinjau"; reasonLabel: string; hits: string[]; notes: string[] };
type Hist = { version: number; action: string; actor: string; at: string; snapshot: { phrases?: string[]; name?: string; status?: string } };
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("id-ID", { timeZone: "Asia/Jakarta", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—");
const RUN_BADGE: Record<string, "ok" | "warn" | "bad" | "na" | undefined> = { diterapkan: "ok", tidak_cocok: "na", perlu_ditinjau: "warn", dilewati_ai_off: "na", gagal: "bad", menunggu: "warn" };
const RESULT_LABEL: Record<string, string> = { diterapkan: "dipasang", sudah_ada: "sudah ada", tidak_cocok: "tidak cocok", dilewati: "dilewati", perlu_ditinjau: "perlu ditinjau" };

type Props = {
  labels: LabelRow[]; rules: RuleRow[]; runs: RunRow[]; channels: { id: string; name: string }[];
  canManageLabels: boolean; canViewRules: boolean; canSimulate: boolean; canAllChannelRules: boolean; manageRuleChannelIds: string[]; notice: string;
};

export function LabelsManager(p: Props) {
  const [tab, setTab] = useState<"label" | "aturan" | "simulasi" | "hasil">("label");
  const tabs: [typeof tab, string, boolean][] = [["label", "Label", true], ["aturan", "Aturan otomatis", p.canViewRules], ["simulasi", "Simulasi", p.canSimulate], ["hasil", "Hasil pemrosesan", p.canViewRules]];
  return (
    <>
      <div className="tabbar" role="tablist" aria-label="Bagian label">
        {tabs.filter(([, , show]) => show).map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{l}</button>)}
      </div>
      {tab === "label" && <LabelsTab {...p} />}
      {tab === "aturan" && <RulesTab {...p} />}
      {tab === "simulasi" && <SimulationTab {...p} />}
      {tab === "hasil" && <RunsTab {...p} />}
    </>
  );
}

function LabelsTab({ labels, canManageLabels }: Props) {
  const a = useAction();
  const [f, setF] = useState({ name: "", color: "#2563eb", description: "" });
  const [edit, setEdit] = useState<{ id: string; name: string; color: string; description: string } | null>(null);
  const create = async (e: FormEvent) => { e.preventDefault(); const r = await a.run("POST", "/api/v1/labels", { name: f.name, color: f.color, description: f.description || null }, { success: "Label dibuat." }); if (r.ok) setF({ ...f, name: "", description: "" }); };
  return (
    <>
      {canManageLabels ? (
        <form className="card" onSubmit={create} aria-label="Buat label">
          <h2 style={{ marginTop: 0 }}>Buat label</h2>
          <div className="row">
            <div><label htmlFor="lb-name">Nama</label><input id="lb-name" value={f.name} maxLength={60} required onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
            <div style={{ flex: "0 1 110px" }}><label htmlFor="lb-color">Warna</label><input id="lb-color" type="color" value={f.color} onChange={(e) => setF({ ...f, color: e.target.value })} /></div>
          </div>
          <label htmlFor="lb-desc">Keterangan (opsional)</label>
          <input id="lb-desc" value={f.description} maxLength={200} onChange={(e) => setF({ ...f, description: e.target.value })} />
          <p className="small muted">Nama tidak boleh kembar (huruf besar/kecil dan spasi ganda dianggap sama). Label tidak dihapus — diarsipkan — agar riwayat chat tetap utuh. Label hanya ada di TE One; tidak tersinkron ke WhatsApp Business App maupun Halo AI.</p>
          <Feedback error={a.error} ok={a.ok} />
          <button type="submit" disabled={a.pending}>Simpan</button>
        </form>
      ) : <Notice kind="info">Definisi label dikelola oleh pengguna dengan izin <strong>Kelola definisi label</strong> di semua channel. Anda dapat memasang label pada chat sesuai izin channel Anda.</Notice>}
      <div className="card tablewrap">
        <table>
          <thead><tr><th>Label</th><th>Keterangan</th><th>Pemakaian</th><th>Status</th>{canManageLabels && <th />}</tr></thead>
          <tbody>
            {labels.length === 0 && <tr><td colSpan={5} className="muted">Belum ada label.</td></tr>}
            {labels.map((l) => (
              <tr key={l.id}>
                <td>{edit?.id === l.id ? <div className="row"><input aria-label="Nama" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /><input aria-label="Warna" type="color" style={{ flex: "0 1 70px" }} value={edit.color} onChange={(e) => setEdit({ ...edit, color: e.target.value })} /></div> : <LabelChip l={{ id: l.id, name: l.name, color: l.color, archived: l.status === "arsip" }} />}{l.isSample && <> <Badge kind="sample">CONTOH</Badge></>}</td>
                <td>{edit?.id === l.id ? <input aria-label="Keterangan" value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /> : (l.description ?? <span className="muted">—</span>)}</td>
                <td className="small">{l.usage ? <>{l.usage.activeRules > 0 ? <Badge kind="ok">{l.usage.activeRules} aturan aktif</Badge> : <span className="muted">tidak dipakai aturan aktif</span>} · {l.usage.rules} aturan · {l.usage.conversations} chat</> : <span className="muted">—</span>}</td>
                <td>{l.status === "aktif" ? <Badge kind="ok">Aktif</Badge> : <Badge kind="na">Arsip</Badge>}</td>
                {canManageLabels && (
                  <td style={{ whiteSpace: "nowrap" }}>
                    {edit?.id === l.id ? (
                      <><button type="button" disabled={a.pending} onClick={async () => { const r = await a.run("PATCH", `/api/v1/labels/${l.id}`, { name: edit.name, color: edit.color, description: edit.description || null }, { success: "Disimpan." }); if (r.ok) setEdit(null); }}>Simpan</button> <button type="button" className="secondary" onClick={() => setEdit(null)}>Batal</button></>
                    ) : (
                      <><button type="button" className="secondary" onClick={() => setEdit({ id: l.id, name: l.name, color: l.color, description: l.description ?? "" })}>Ubah</button> <button type="button" className="secondary" disabled={a.pending} onClick={() => void a.run("POST", `/api/v1/labels/${l.id}/archive`, { archived: l.status === "aktif" }, { success: l.status === "aktif" ? "Label diarsipkan." : "Label dipulihkan." })}>{l.status === "aktif" ? "Arsipkan" : "Pulihkan"}</button></>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
        {!canManageLabels && <Feedback error={a.error} ok={a.ok} />}
      </div>
    </>
  );
}

function RulesTab({ labels, rules, channels, canAllChannelRules, manageRuleChannelIds, notice }: Props) {
  const a = useAction();
  const api = useApi();
  const canManage = canAllChannelRules || manageRuleChannelIds.length > 0;
  const blank = { id: "", name: "", labelId: "", channelId: canAllChannelRules ? "" : (manageRuleChannelIds[0] ?? ""), matchMode: "any" as "any" | "all", runWhenAiOff: false, phrases: "", version: 0 };
  const [f, setF] = useState(blank);
  const [hist, setHist] = useState<{ id: string; items: Hist[] } | null>(null);
  const activeLabels = labels.filter((l) => l.status === "aktif");
  const chName = (id: string | null) => (id ? (channels.find((c) => c.id === id)?.name ?? "Channel lain") : "Semua channel");
  const mayEdit = (r: RuleRow) => (r.channelId ? manageRuleChannelIds.includes(r.channelId) : canAllChannelRules);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const body = { name: f.name, labelId: f.labelId, channelId: f.channelId || null, phrases: f.phrases.split("\n"), matchMode: f.matchMode, runWhenAiOff: f.runWhenAiOff };
    const r = f.id ? await a.run("PATCH", `/api/v1/label-rules/${f.id}`, { ...body, expectedVersion: f.version }, { success: "Aturan disimpan sebagai versi baru." }) : await a.run("POST", "/api/v1/label-rules", body, { success: "Aturan dibuat (nonaktif). Aktifkan agar mulai berlaku untuk pesan BARU." });
    if (r.ok) setF(blank);
  };
  const showHist = useCallback(async (id: string) => { if (hist?.id === id) { setHist(null); return; } const r = await api<{ items: Hist[] }>("GET", `/api/v1/label-rules/${id}/history`); if (r.ok) setHist({ id, items: r.data.items }); }, [api, hist]);
  return (
    <>
      <Notice kind="warn">{notice}</Notice>
      <p className="small muted">Aturan hanya menilai pesan pelanggan <strong>baru</strong> yang diterima setelah aturan diaktifkan (tanpa backfill) dan tidak berjalan untuk history, pesan keluar, atau echo dari HP. Pemrosesan label tidak pernah mengirim pesan, menyalakan AI, atau membuat follow-up. Kondisi berbasis AI: <NotAvailable /></p>
      {canManage && (
        <form className="card" onSubmit={submit} aria-label={f.id ? "Ubah aturan" : "Buat aturan"}>
          <h2 style={{ marginTop: 0 }}>{f.id ? `Ubah aturan (v${f.version})` : "Buat aturan"}</h2>
          <div className="row">
            <div><label htmlFor="ru-name">Nama aturan</label><input id="ru-name" value={f.name} maxLength={80} required onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
            <div><label htmlFor="ru-label">Label tujuan</label><select id="ru-label" value={f.labelId} required onChange={(e) => setF({ ...f, labelId: e.target.value })}><option value="">— pilih —</option>{activeLabels.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></div>
            <div><label htmlFor="ru-ch">Channel</label><select id="ru-ch" value={f.channelId} onChange={(e) => setF({ ...f, channelId: e.target.value })}>{canAllChannelRules && <option value="">Semua channel</option>}{channels.filter((c) => canAllChannelRules || manageRuleChannelIds.includes(c.id)).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
          </div>
          <label htmlFor="ru-phr">Kata/frasa (satu per baris, maks. 20)</label>
          <textarea id="ru-phr" rows={4} value={f.phrases} required onChange={(e) => setF({ ...f, phrases: e.target.value })} placeholder={"demi chef\ndaftar kelas"} />
          <div className="row">
            <div><label htmlFor="ru-mode">Cocokkan</label><select id="ru-mode" value={f.matchMode} onChange={(e) => setF({ ...f, matchMode: e.target.value as "any" | "all" })}><option value="any">Salah satu kata/frasa</option><option value="all">Semua kata/frasa</option></select></div>
            <div><label>Agent (opsional)</label><div className="small muted" style={{ padding: ".5rem 0" }}>Pembatasan per agent <NotAvailable stage={4} /></div></div>
          </div>
          <label className="check"><input type="checkbox" checked={f.runWhenAiOff} onChange={(e) => setF({ ...f, runWhenAiOff: e.target.checked })} /> Tetap berjalan saat AI Off pada chat <Badge kind="sample">ASUMSI D-17</Badge></label>
          <p className="small muted" style={{ margin: 0 }}>Bawaan: mati — saat AI Off aturan dilewati dan hasilnya tercatat “Dilewati (AI Off)”. Keputusan D-17 masih terbuka.</p>
          <Feedback error={a.error} ok={a.ok} />
          <div style={{ marginTop: ".5rem" }}><button type="submit" disabled={a.pending}>{f.id ? "Simpan versi baru" : "Simpan"}</button> {f.id && <button type="button" className="secondary" onClick={() => setF(blank)}>Batal</button>}</div>
        </form>
      )}
      <div className="card tablewrap">
        <table>
          <thead><tr><th>Aturan</th><th>Label</th><th>Channel</th><th>Kata/frasa</th><th>Status</th><th /></tr></thead>
          <tbody>
            {rules.length === 0 && <tr><td colSpan={6} className="muted">Belum ada aturan.</td></tr>}
            {rules.map((r) => (
              <tr key={r.id}>
                <td><strong>{r.name}</strong><div className="small muted">v{r.version}{r.runWhenAiOff ? " · jalan saat AI Off" : ""}{r.agentName ? ` · agent ${r.agentName}` : ""}</div></td>
                <td><LabelChip l={{ id: r.labelId, name: r.labelName, color: r.labelColor, archived: r.labelArchived }} /></td>
                <td>{chName(r.channelId)}</td>
                <td className="small">{r.matchMode === "all" ? "SEMUA: " : "SALAH SATU: "}{r.phrases.join(" · ")}</td>
                <td>{r.status === "aktif" ? <Badge kind="ok">Aktif</Badge> : <Badge kind="na">Nonaktif</Badge>}<div className="small muted">{r.activatedAt ? `aktif sejak ${when(r.activatedAt)}` : "belum pernah aktif"}</div></td>
                <td style={{ whiteSpace: "nowrap" }}>
                  {mayEdit(r) && <button type="button" className="secondary" onClick={() => setF({ id: r.id, name: r.name, labelId: r.labelId, channelId: r.channelId ?? "", matchMode: r.matchMode, runWhenAiOff: r.runWhenAiOff, phrases: r.phrases.join("\n"), version: r.version })}>Ubah</button>}{" "}
                  {mayEdit(r) && <button type="button" className="secondary" disabled={a.pending} onClick={() => void a.run("POST", `/api/v1/label-rules/${r.id}/active`, { active: r.status !== "aktif", expectedVersion: r.version }, { success: r.status === "aktif" ? "Aturan dinonaktifkan." : "Aturan diaktifkan: hanya pesan baru yang akan dinilai." })}>{r.status === "aktif" ? "Nonaktifkan" : "Aktifkan"}</button>}{" "}
                  <button type="button" className="link small" onClick={() => void showHist(r.id)}>{hist?.id === r.id ? "Tutup riwayat" : "Riwayat"}</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {hist && (
          <div style={{ marginTop: ".5rem" }}>
            <strong>Riwayat versi</strong>
            <ul className="small" style={{ margin: ".2rem 0 0 1rem", padding: 0 }}>{hist.items.map((h) => <li key={h.version}>v{h.version} · {h.action} · {h.actor} · {when(h.at)}{h.snapshot.phrases ? <span className="muted"> — {h.snapshot.phrases.join(" · ")}</span> : null}</li>)}</ul>
          </div>
        )}
        {!canManage && <p className="small muted">Anda hanya dapat melihat aturan.</p>}
      </div>
    </>
  );
}

function SimulationTab({ rules, notice }: Props) {
  const api = useApi();
  const [text, setText] = useState("");
  const [ruleId, setRuleId] = useState("");
  const [draft, setDraft] = useState("");
  const [useDraft, setUseDraft] = useState(false);
  const [res, setRes] = useState<Sim[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    const r = await api<{ results: Sim[] }>("POST", "/api/v1/label-simulations", { text, ...(useDraft ? { draft: { phrases: draft.split("\n") } } : ruleId ? { ruleId } : {}) });
    setBusy(false);
    if (r.ok) setRes(r.data.results); else { setRes(null); setErr(describeError(r.error)); }
  };
  return (
    <form className="card" onSubmit={run} aria-label="Simulasi aturan">
      <h2 style={{ marginTop: 0 }}>Simulasi aturan</h2>
      <Notice kind="info">Simulasi <strong>tidak berdampak apa pun</strong> pada chat, WhatsApp, AI, pipeline, atau follow-up. Ia hanya menampilkan apakah sebuah pesan contoh akan cocok.</Notice>
      <label htmlFor="sim-text">Pesan contoh</label>
      <textarea id="sim-text" rows={3} value={text} maxLength={4096} onChange={(e) => setText(e.target.value)} placeholder="Tulis pesan pelanggan contoh (jangan memakai data pelanggan sungguhan)" />
      <label className="check"><input type="checkbox" checked={useDraft} onChange={(e) => setUseDraft(e.target.checked)} /> Uji kata/frasa yang sedang saya susun (belum disimpan)</label>
      {useDraft
        ? <><label htmlFor="sim-draft">Kata/frasa (satu per baris)</label><textarea id="sim-draft" rows={3} value={draft} onChange={(e) => setDraft(e.target.value)} /></>
        : <><label htmlFor="sim-rule">Aturan</label><select id="sim-rule" value={ruleId} onChange={(e) => setRuleId(e.target.value)}><option value="">Semua aturan yang dapat saya simulasikan</option>{rules.map((r) => <option key={r.id} value={r.id}>{r.name}{r.status === "aktif" ? "" : " (nonaktif)"}</option>)}</select></>}
      <p className="small muted">{notice}</p>
      {err && <Notice kind="error">{err}</Notice>}
      <button type="submit" disabled={busy}>Jalankan simulasi</button>
      {res && (
        <ul style={{ listStyle: "none", padding: 0, marginTop: ".75rem" }} aria-live="polite">
          {res.length === 0 && <li className="muted">Tidak ada aturan untuk disimulasikan.</li>}
          {res.map((s, k) => (
            <li key={k} className="card" style={{ margin: ".4rem 0" }}>
              <Badge kind={s.verdict === "cocok" ? "ok" : s.verdict === "perlu_ditinjau" ? "warn" : "na"}>{s.verdict === "cocok" ? "Cocok" : s.verdict === "perlu_ditinjau" ? "Perlu ditinjau" : "Tidak cocok"}</Badge> <strong>{s.ruleName ?? "Draf"}</strong>
              <div className="small">{s.reasonLabel}{s.hits.length ? ` — ditemukan: ${s.hits.join(", ")}` : ""}</div>
              {s.notes.map((n, i) => <div key={i} className="small muted">• {n}</div>)}
            </li>
          ))}
        </ul>
      )}
    </form>
  );
}

function RunsTab({ runs }: Props) {
  const a = useAction();
  const api = useApi();
  const [items, setItems] = useState(runs);
  const [status, setStatus] = useState("");
  const load = async (s: string) => { setStatus(s); const r = await api<{ items: RunRow[] }>("GET", `/api/v1/label-runs${s ? `?status=${s}` : ""}`); if (r.ok) setItems(r.data.items); };
  return (
    <div className="card tablewrap">
      <h2 style={{ marginTop: 0 }}>Hasil pemrosesan label otomatis</h2>
      <p className="small muted">Satu baris per pesan pelanggan baru yang dinilai. Isi pesan tidak ditampilkan di sini. “Proses ulang” tetap tunduk pada semua pengaman (tanpa backfill, tidak memasang kembali label yang dihapus admin) dan tidak pernah mengirim pesan atau menyalakan AI.</p>
      <div className="row" style={{ maxWidth: 360 }}><div><label htmlFor="rn-st">Status</label><select id="rn-st" value={status} onChange={(e) => void load(e.target.value)}><option value="">Semua</option><option value="diterapkan">Diterapkan</option><option value="tidak_cocok">Tidak ada aturan yang cocok</option><option value="perlu_ditinjau">Perlu ditinjau</option><option value="dilewati_ai_off">Dilewati (AI Off)</option><option value="gagal">Gagal diproses</option><option value="menunggu">Menunggu proses</option></select></div></div>
      <table>
        <thead><tr><th>Waktu</th><th>Channel</th><th>Status</th><th>Aturan yang dipertimbangkan</th><th /></tr></thead>
        <tbody>
          {items.length === 0 && <tr><td colSpan={5} className="muted">Belum ada hasil.</td></tr>}
          {items.map((r) => (
            <tr key={r.id}>
              <td className="small">{when(r.at)}</td><td>{r.channelName}</td>
              <td><Badge kind={RUN_BADGE[r.status]}>{r.statusLabel}</Badge>{r.reason && <div className="small muted">{r.reason}</div>}</td>
              <td className="small">{r.outcome.length === 0 ? <span className="muted">—</span> : r.outcome.map((o, k) => <div key={k}>{o.ruleName} v{o.version}: {RESULT_LABEL[o.result] ?? o.result} <span className="muted">({o.reason})</span></div>)}</td>
              <td>{r.canReprocess && <button type="button" className="secondary" disabled={a.pending} onClick={async () => { const x = await a.run("POST", `/api/v1/label-runs/${r.id}/reprocess`, undefined, { refresh: false, success: "Diproses ulang." }); if (x.ok) await load(status); }}>Proses ulang</button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <Feedback error={a.error} ok={a.ok} />
    </div>
  );
}
