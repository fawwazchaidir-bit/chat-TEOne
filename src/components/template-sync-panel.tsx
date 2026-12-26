"use client";
/**
 * Panel sinkron daftar template WhatsApp per channel (Tahap 6, PR A; ADR-0045), mengikuti pola `HistorySyncPanel`. Izin dan flag dihitung di SERVER halaman channel
 * (`view`); tombol di sini hanya mencerminkannya — penjaga sebenarnya tetap server (flag `template_whatsapp` mati ⇒ 404 FEATURE_DISABLED SEBELUM izin; `template.sync` pada channel;
 * channel operasional/arsip ditolak). Sinkron MANUAL, teraudit, tanpa percobaan ulang otomatis; galat Meta ditampilkan apa adanya. Daftar dimuat malas (saat ditampilkan).
 * Tanpa innerHTML: nama template, alasan tidak didukung, dan teks lain dari Meta dirender sebagai teks React.
 */
import { useCallback, useRef, useState } from "react";
import { Badge, NotAvailable } from "./ui";
import { Notice, describeError, useApi } from "./client";

export type TemplatePanelView =
  | { available: false }
  | { available: true; canView: boolean; canSync: boolean; /** Channel operasional (Admisi/Hotline): tidak boleh disentuh sebelum Tahap 9. */ operational: boolean; /** Channel sudah dipetakan ke WABA/phone_number_id. */ connected: boolean };

type Item = { name: string; language: string; category: string; status: string; supported: boolean; unsupportedReason: string | null; removed: boolean; syncedAt: string; sendable: boolean };
type ListResp = { configured: boolean; items: Item[]; syncedAt: string | null };
type Summary = { total: number; approved: number; supported: number; added: number; changed: number; removed: number; invalid: number; syncedAt: string };

const wib = (iso: string) => new Date(iso).toLocaleString("id-ID", { timeZone: "Asia/Jakarta", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
const STATUS_KIND = (s: string): "ok" | "warn" | "bad" | "na" => (s === "APPROVED" ? "ok" : ["PENDING", "IN_APPEAL", "PENDING_DELETION"].includes(s) ? "warn" : ["REJECTED", "DISABLED", "PAUSED", "LIMIT_EXCEEDED"].includes(s) ? "bad" : "na");
/** Alasan tidak dapat dikirim, dalam urutan yang sama dengan pemeriksaan server (`sendBlockReason`): hilang → status → didukung → umur salinan. */
function whyNot(i: Item): string {
  if (i.removed) return "Hilang di Meta";
  if (i.status !== "APPROVED") return `Belum disetujui (status ${i.status})`;
  if (!i.supported) return `Tidak didukung: ${i.unsupportedReason ?? "komponen belum didukung"}`;
  return "Salinan kedaluwarsa — sinkronkan ulang";
}

export function TemplateSyncPanel({ channelId, view }: { channelId: string; view: TemplatePanelView }) {
  if (!view.available) return <p className="small muted">Template WhatsApp (sinkron daftar dari Meta): <NotAvailable stage={6} /> — feature flag <code className="mono">template_whatsapp</code> masih mati.</p>;
  return <ActivePanel channelId={channelId} view={view} />;
}

function ActivePanel({ channelId, view }: { channelId: string; view: Extract<TemplatePanelView, { available: true }> }) {
  const api = useApi();
  const [data, setData] = useState<ListResp | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [off, setOff] = useState(false); // server menjawab 404 FEATURE_DISABLED
  const [syncing, setSyncing] = useState(false);
  const [syncErr, setSyncErr] = useState<string | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [open, setOpen] = useState(false); // daftar dimuat malas: tombol (bukan <details> bersarang, agar tidak mengganggu pemilih `summary` pada panel koneksi induknya)
  const busy = useRef(false);
  const loaded = useRef(false);
  const canList = view.canView || view.canSync;

  const load = useCallback(async () => {
    setLoading(true);
    const r = await api<ListResp>("GET", `/api/v1/channels/${channelId}/templates`);
    setLoading(false);
    if (r.ok) { setData({ configured: !!r.data?.configured, items: Array.isArray(r.data?.items) ? r.data.items : [], syncedAt: r.data?.syncedAt ?? null }); setLoadErr(null); }
    else if (r.status === 404 && r.error.code === "FEATURE_DISABLED") setOff(true);
    else setLoadErr(r.status === 0 ? "Koneksi terputus. Daftar template belum dimuat." : describeError(r.error));
  }, [api, channelId]);

  const sync = async () => {
    if (busy.current) return;
    busy.current = true; setSyncing(true); setSyncErr(null); setSummary(null);
    const r = await api<Summary>("POST", `/api/v1/channels/${channelId}/templates/sync`);
    busy.current = false; setSyncing(false);
    if (r.ok) { setSummary(r.data); loaded.current = true; setOpen(true); await load(); }
    else if (r.status === 404 && r.error.code === "FEATURE_DISABLED") setOff(true);
    else setSyncErr(r.status === 0 ? "Koneksi terputus. Hasil sinkron tidak diketahui — muat ulang daftar untuk memeriksa; tidak ada percobaan ulang otomatis." : `${describeError(r.error)}${r.error.code && r.error.code !== "UNKNOWN" ? ` (kode ${r.error.code})` : ""}`);
  };

  if (off) return <p className="small muted">Template WhatsApp (sinkron daftar dari Meta): <NotAvailable stage={6} /> — fitur belum menyala di lingkungan ini (server menjawab 404).</p>;
  const sendable = data ? data.items.filter((i) => i.sendable).length : null;
  return (
    <div aria-label="Template WhatsApp">
      <h3>Template WhatsApp <Badge kind="warn">Belum terbukti nyata</Badge></h3>
      <p className="small muted">Daftar disalin dari Meta untuk WABA channel ini secara <strong>manual</strong> (teraudit, tanpa percobaan ulang otomatis). Template dibuat dan diajukan di Meta Business Manager, bukan di TE One. Dari inbox hanya template <strong>APPROVED</strong> milik WABA channel ini yang didukung TE One, tidak hilang di Meta, dan disalin belum terlalu lama yang dapat dikirim (batas umur salinan ditentukan server; bawaan ASUMSI 24 jam). Belum ada uji dengan Meta sungguhan.</p>
      {view.canSync ? (
        <p>
          <button type="button" disabled={syncing || view.operational || !view.connected} onClick={() => void sync()}>{syncing ? "Menyinkronkan…" : "Sinkronkan daftar template"}</button>
          {view.operational && <span className="small muted"> Channel operasional tidak boleh disentuh sebelum Tahap 9 (AGENTS.md §3.1).</span>}
          {!view.operational && !view.connected && <span className="small muted"> Petakan channel ke WABA/phone_number_id terlebih dahulu (panel koneksi di atas).</span>}
        </p>
      ) : <p className="small muted">Menyinkronkan daftar memerlukan izin <code className="mono">template.sync</code> pada channel ini.</p>}
      {syncErr && <Notice kind="error">{syncErr}</Notice>}
      {summary && (
        <Notice kind="info">
          <strong>Sinkron selesai ({wib(summary.syncedAt)} WIB).</strong> Total {summary.total} · disetujui Meta {summary.approved} · didukung TE One {summary.supported} · baru {summary.added} · berubah {summary.changed} · baru ditandai hilang di Meta {summary.removed}
          {summary.invalid > 0 ? ` · entri cacat dilewati ${summary.invalid}` : ""}
          {sendable !== null ? ` · dapat dikirim sekarang ${sendable}` : ""}.
        </Notice>
      )}
      {!canList ? <p className="small muted">Anda tidak berizin melihat daftar template channel ini (<code className="mono">template.view</code>).</p> : (
        <>
          <p><button type="button" className="secondary" aria-expanded={open} onClick={() => { const next = !open; setOpen(next); if (next && !loaded.current) { loaded.current = true; void load(); } }}>{open ? "Sembunyikan daftar template" : "Tampilkan daftar template"}</button>{open && data ? <span className="small muted"> {data.items.length} template tersimpan</span> : null}</p>
          {open && (
            <div aria-label="Daftar template tersimpan">
              {loading && <p className="small muted">Memuat…</p>}
              {loadErr && <Notice kind="error">{loadErr} <button type="button" className="link small" onClick={() => void load()}>Coba lagi</button></Notice>}
              {data && !data.configured && <p className="small muted">Channel ini belum dipetakan ke WABA, jadi belum ada daftar template.</p>}
              {data && data.configured && data.items.length === 0 && <p className="small muted">Belum ada template tersimpan untuk WABA channel ini{view.canSync ? ". Jalankan sinkron di atas." : "; minta admin berizin menyinkronkannya."}</p>}
              {data && data.items.length > 0 && (
                <>
                  <p className="small muted">Terakhir disinkronkan: {data.syncedAt ? `${wib(data.syncedAt)} WIB` : "belum pernah"} · dapat dikirim sekarang: {sendable}</p>
                  <div className="tablewrap" style={{ maxHeight: "50vh", overflowY: "auto" }}>
                    <table>
                      <thead><tr><th>Nama</th><th>Bahasa</th><th>Kategori</th><th>Status Meta</th><th>Dapat dikirim dari inbox?</th><th>Disinkronkan</th></tr></thead>
                      <tbody>
                        {data.items.map((i) => (
                          <tr key={`${i.name}|${i.language}`}>
                            <td className="mono">{i.name}</td>
                            <td>{i.language}</td>
                            <td>{i.category}</td>
                            <td><Badge kind={STATUS_KIND(i.status)}>{i.status}</Badge>{i.removed && <> <Badge kind="bad">Hilang di Meta</Badge></>}</td>
                            <td>{i.sendable ? <Badge kind="ok">Dapat dikirim</Badge> : <span className="small muted">{whyNot(i)}</span>}</td>
                            <td className="small">{wib(i.syncedAt)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
