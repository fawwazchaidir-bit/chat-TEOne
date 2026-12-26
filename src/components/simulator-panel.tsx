"use client";
import { useState, type FormEvent } from "react";
import { REASON_LABEL } from "@/modules/ai-agents/config";
import type { SimResult, SimulatorQuota } from "@/modules/ai-simulator";
import { Badge } from "./ui";
import { Feedback, useAction } from "./client";

type Agent = { id: string; name: string; status: string; versions: Array<{ target: "draft" | "terbit"; no: number }> };
type Turn = { role: "user" | "assistant"; content: string };
const fmt = (s: string) => new Date(s).toLocaleString("id-ID", { timeZone: "Asia/Jakarta", dateStyle: "medium", timeStyle: "medium" });

export function SimulatorPanel({ agents, label, maxTurns, maxChars, quota: initialQuota }: { agents: Agent[]; label: string; maxTurns: number; maxChars: number; quota: SimulatorQuota }) {
  const a = useAction();
  const [agentId, setAgentId] = useState(agents[0]?.id ?? "");
  const cur = agents.find((x) => x.id === agentId);
  const [target, setTarget] = useState<"draft" | "terbit">(cur?.versions.find((v) => v.target === "terbit") ? "terbit" : "draft");
  const [history, setHistory] = useState<Turn[]>([]); // giliran sebelumnya (opsional; pelanggan/agent)
  const [text, setText] = useState("");
  const [result, setResult] = useState<SimResult | null>(null);
  const [last, setLast] = useState<Turn[] | null>(null);
  const [quota, setQuota] = useState<SimulatorQuota>(initialQuota);

  const pickAgent = (id: string) => {
    setAgentId(id);
    const ag = agents.find((x) => x.id === id);
    setTarget(ag?.versions.find((v) => v.target === "terbit") ? "terbit" : "draft");
    setResult(null);
  };
  const exec = async (turns: Turn[]) => {
    setLast(turns);
    await a.run<SimResult>("POST", "/api/v1/ai-simulator", { agentId, target, turns }, { refresh: false, onOk: (r) => { setResult(r); setQuota(r.quota); } });
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    await exec([...history, { role: "user", content: t }]);
  };
  const continueWith = () => { // jadikan jawaban simulasi sebagai giliran agent dan lanjutkan percakapan contoh
    if (!result || !last || result.outcome.kind !== "jawab") return;
    setHistory([...last, { role: "assistant" as const, content: result.outcome.text }].slice(-(maxTurns - 1)));
    setText(""); setResult(null);
  };
  const ver = cur?.versions.find((v) => v.target === target);

  return (
    <div className="stack">
      <div className="notice warn" role="status"><strong>SIMULASI</strong> — {label}. Jangan tempel data pelanggan asli (nama, nomor, isi chat): pesan yang diketik diteruskan ke provider AI setelah penyamaran data otomatis. Biaya panggilan model tetap terhitung.</div>
      <div className={quota.blocked ? "notice error" : "notice info"} role="status" data-testid="sim-quota">
        {quota.blocked === "harian" && <><strong>Jatah simulator hari ini habis</strong> ({quota.daily.used} dari {quota.daily.limit} panggilan model). Dihitung ulang {fmt(quota.daily.resetAt)}. </>}
        {quota.blocked === "plafon_bulanan" && <><strong>Plafon simulator bulan ini tercapai</strong> (USD {quota.monthly.capUsd.toFixed(2)} = {(quota.monthly.share * 100).toFixed(0)}% anggaran AI), agar jawaban AI ke pelanggan tidak terhenti. Hubungi Super Admin. </>}
        {!quota.blocked && <>Jatah simulator hari ini: <strong>{quota.daily.remaining}</strong> dari {quota.daily.limit} panggilan model tersisa (satu simulasi memakai 1–2). </>}
        <span className="muted small">Batas ini melindungi anggaran AI gabungan; jawaban AI ke pelanggan tidak ikut terpakai.</span>
      </div>
      <Feedback error={a.error} ok={a.ok} />
      <form className="card" onSubmit={(e) => void submit(e)}>
        <div className="row">
          <div><label htmlFor="sim-agent">Agent</label>
            <select id="sim-agent" value={agentId} onChange={(e) => pickAgent(e.target.value)}>{agents.length === 0 && <option value="">(belum ada agent)</option>}{agents.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.status})</option>)}</select></div>
          <div><label htmlFor="sim-ver">Versi</label>
            <select id="sim-ver" value={target} onChange={(e) => { setTarget(e.target.value as "draft" | "terbit"); setResult(null); }}>
              {(cur?.versions ?? []).map((v) => <option key={v.target} value={v.target}>{v.target === "terbit" ? "Terbit (yang dipakai chat nyata)" : "Draft (belum terbit)"} · v{v.no}</option>)}
            </select></div>
        </div>
        {history.length > 0 && (
          <div className="small" style={{ margin: ".5rem 0" }}>
            <strong>Percakapan contoh sejauh ini</strong> <button type="button" className="secondary" onClick={() => { setHistory([]); setResult(null); }}>Mulai ulang</button>
            <ol>{history.map((t, i) => <li key={i}><Badge kind={t.role === "user" ? "sample" : "ok"}>{t.role === "user" ? "Pelanggan (contoh)" : "Agent (simulasi)"}</Badge> {t.content}</li>)}</ol>
          </div>
        )}
        <label htmlFor="sim-text">Pesan pelanggan contoh</label>
        <textarea id="sim-text" rows={3} maxLength={maxChars} value={text} onChange={(e) => setText(e.target.value)} placeholder="Contoh: Halo, mau tanya jadwal pelatihan HACCP dan biayanya" />
        <p className="small muted">Maksimal {maxChars} karakter per pesan, {maxTurns} giliran.</p>
        <button type="submit" disabled={a.pending || !agentId || !ver || !text.trim() || !!quota.blocked}>{a.pending ? "Menjalankan simulasi…" : "Jalankan simulasi"}</button>{" "}
        {last && <button type="button" className="secondary" disabled={a.pending || !!quota.blocked} onClick={() => void exec(last)}>Ulangi kasus yang sama</button>}
      </form>

      {result && (
        <div className="card" aria-live="polite">
          <h2 style={{ marginTop: 0 }}><Badge kind="warn">SIMULASI</Badge> Hasil</h2>
          <p className="small muted">{result.agent.name} · versi {result.version.status} v{result.version.no} · {fmt(result.at)} · {result.turns} giliran</p>
          {result.outcome.kind === "jawab" && (
            <>
              <p><Badge kind="ok">JAWAB</Badge> Jawaban yang akan dikirim aplikasi:</p>
              <pre className="mono" style={{ whiteSpace: "pre-wrap" }}>{result.outcome.text}</pre>
              <p className="small">Tautan pendaftaran: {result.outcome.link ? `ya (${result.outcome.link.kode} / ${result.outcome.link.kodeBatch})` : "tidak"} · Brief: {result.outcome.brief ? `ya (${result.outcome.brief.kode}${result.outcome.brief.kodeBatch ? ` / ${result.outcome.brief.kodeBatch}` : ""})` : "tidak"}</p>
              <button type="button" className="secondary" onClick={continueWith}>Lanjutkan percakapan dari jawaban ini</button>
            </>
          )}
          {result.outcome.kind === "eskalasi" && (
            <>
              <p><Badge kind="bad">ESKALASI</Badge> Aplikasi akan menyerahkan ke manusia (tidak ada jawaban otomatis).</p>
              <ul className="small">
                <li>Alasan: <strong>{REASON_LABEL[result.outcome.reason] ?? result.outcome.reason}</strong> <span className="muted">(pemicu teknis: <code className="mono">{result.outcome.trigger}</code>)</span></li>
                {result.outcome.alasanModel && <li>{result.outcome.alasanModel === "jawab" ? <>Model memutuskan <strong>menjawab</strong></> : <>Alasan pilihan model: <strong>{REASON_LABEL[result.outcome.alasanModel as keyof typeof REASON_LABEL] ?? result.outcome.alasanModel}</strong></>} → dieskalasi/dinaikkan KODE menjadi <strong>{REASON_LABEL[result.outcome.reason] ?? result.outcome.reason}</strong> <span className="muted">(penanda: <code className="mono">{((result.outcome.penandaEskalasi?.length ? result.outcome.penandaEskalasi : result.outcome.penandaKeluhan) ?? []).join(", ") || "-"}</code>)</span></li>}
                <li>Tim tujuan: {result.outcome.team ? <><strong>{result.outcome.team.name}</strong>{!result.outcome.team.active && <> <Badge kind="bad">nonaktif</Badge></>}</> : <Badge kind="bad">tidak ada tim tujuan</Badge>}{!result.outcome.routed && <> — <strong>eskalasi gagal dirutekan; 0 pesan ke pelanggan</strong></>}</li>
                <li>Notifikasi staf: {result.outcome.notify.note}</li>
              </ul>
              {result.outcome.intro && <><p className="small"><strong>Pesan pengantar ke pelanggan:</strong></p><pre className="mono" style={{ whiteSpace: "pre-wrap" }}>{result.outcome.intro}</pre></>}
              <details><summary className="small">Ringkasan untuk tim (pratinjau)</summary><pre className="mono small" style={{ whiteSpace: "pre-wrap" }}>{JSON.stringify(result.outcome.summary, null, 2)}</pre></details>
            </>
          )}
          {result.outcome.kind === "batas_biaya" && <p><Badge kind="warn">BATAS BIAYA</Badge> {result.outcome.note}</p>}
          <h3>Sumber yang dipakai</h3>
          {result.sources.length === 0 ? <p className="small muted">Tidak ada sumber (kartu/knowledge) pada konteks.</p> : (
            <ul className="small">{result.sources.map((s) => <li key={`${s.tipe}-${s.id}`}>{s.tipe === "kartu" ? "Kartu Program" : "Knowledge"}: <strong>{s.nama ?? s.id}</strong>{s.kode?.length ? ` (${s.kode.join(", ")})` : ""} · v{s.versionNo}</li>)}</ul>
          )}
          <p className="small muted">Model: {result.served?.model ?? "—"} · token {result.served?.promptTokens ?? "—"}/{result.served?.completionTokens ?? "—"} · biaya ${result.served?.costUsd ?? "—"} · {result.served?.latencyMs ?? "—"} ms{result.runId && <> · run <code className="mono">{result.runId.slice(0, 8)}</code></>}</p>
        </div>
      )}
    </div>
  );
}
