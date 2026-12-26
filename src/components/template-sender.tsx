"use client";
/**
 * Kirim template WhatsApp manual dari inbox (Tahap 6, PR A; ADR-0044). Semua keputusan ada di SERVER: daftar di sini hanya kemudahan memilih, dan penjaga sebenarnya
 * (APPROVED, WABA cocok, parameter lengkap, penerima uji, idempotensi) dijalankan ulang server tepat sebelum kirim. Pratinjau dan validasi nilai memakai fungsi MURNI yang SAMA
 * dengan server (`template-spec.ts`, diimpor langsung — bukan barrel `whatsapp-adapter` yang memuat kode server) sehingga pratinjau == isi yang disimpan. Tanpa innerHTML:
 * semua teks (termasuk teks template dari Meta dan nilai parameter) dirender sebagai teks React.
 * Kunci idempotensi dibuat sekali per percobaan dan HANYA dirotasi setelah sukses atau saat template/parameter berubah (klik ganda atau ulang jaringan aman: satu pesan).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { NotAvailable } from "./ui";
import { Notice, describeError, useApi } from "./client";
import { paramProblem, renderTemplatePreview, templateButtonLabels, validateParamValues, type ParamSpec } from "@/modules/whatsapp-adapter/template-spec";

type Tpl = { id: string; name: string; language: string; category: string; spec: ParamSpec; components: unknown[]; syncedAt: string };
type ListResp = { items: Tpl[]; maxSyncAgeHours: number };
type SendResp = { messageId: string; status: string; duplicate: boolean; errorCategory: string | null; detail: string | null; aiStatus: string; templateName: string; preview: string };
type Shown = { message: string; code: string | null };
type Flash = { kind: "info" | "warn" | "error"; text: string };

const CATEGORY: Record<string, string> = { UTILITY: "Utility", MARKETING: "Marketing", AUTHENTICATION: "Autentikasi" };
const when = (iso: string) => new Date(iso).toLocaleString("id-ID", { timeZone: "Asia/Jakarta", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
/** Nilai isian disesuaikan dengan jumlah parameter spesifikasi (spesifikasi dapat berubah bila daftar disinkronkan ulang). */
const fit = (v: string[], n: number) => Array.from({ length: n }, (_, i) => v[i] ?? "");
/** Galat kesalahan isian/izin: tidak perlu memuat ulang daftar (data template tidak berubah). Galat lain (status/WABA/sinkron berubah) memuat ulang daftar. */
const NO_RELOAD = new Set(["VALIDATION_ERROR", "TEMPLATE_PARAMETER_TIDAK_VALID", "FORBIDDEN", "RECIPIENT_NOT_ALLOWED"]);
const usable = (t: unknown): t is Tpl => {
  const x = t as Tpl | null;
  return !!x && typeof x.id === "string" && typeof x.name === "string" && Array.isArray(x.components) && Number.isInteger(x.spec?.header) && Number.isInteger(x.spec?.body);
};
const PREVIEW_STYLE = { whiteSpace: "pre-wrap", overflowWrap: "anywhere", background: "var(--surface-2)", border: "1px solid var(--line)", borderRadius: 10, padding: ".5rem .7rem", fontSize: ".86rem" } as const;

export function TemplateSender({ conversationId, onSent }: { conversationId: string; onSent: () => void }) {
  const api = useApi();
  const [list, setList] = useState<Tpl[] | null>(null);
  const [maxAge, setMaxAge] = useState<number | null>(null);
  const [loadErr, setLoadErr] = useState<Shown | null>(null);
  const [off, setOff] = useState(false); // server menjawab 404 FEATURE_DISABLED
  const [loading, setLoading] = useState(true);
  const [templateId, setTemplateId] = useState("");
  const [header, setHeader] = useState<string[]>([]);
  const [body, setBody] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<Shown | null>(null);
  const [flash, setFlash] = useState<Flash | null>(null);
  const [gone, setGone] = useState(false);
  const keyRef = useRef<string | null>(null); // kunci idempotensi percobaan ini (dibuat malas, dirotasi dengan `rotate`)
  const getKey = () => (keyRef.current ??= crypto.randomUUID());
  const rotate = () => { keyRef.current = null; };
  const busyRef = useRef(false);
  const alive = useRef(true);
  const loadSeq = useRef(0);
  const tidRef = useRef(""); tidRef.current = templateId;
  const onSentRef = useRef(onSent); onSentRef.current = onSent;
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    setLoading(true);
    const r = await api<ListResp>("GET", `/api/v1/conversations/${conversationId}/templates`);
    if (!alive.current || seq !== loadSeq.current) return; // jawaban usang diabaikan
    setLoading(false);
    if (r.ok) {
      const items = (Array.isArray(r.data?.items) ? r.data.items : []).filter(usable);
      setList(items); setMaxAge(typeof r.data?.maxSyncAgeHours === "number" ? r.data.maxSyncAgeHours : null); setLoadErr(null); setOff(false);
      const cur = tidRef.current;
      if (cur && !items.some((t) => t.id === cur)) { setTemplateId(""); setHeader([]); setBody([]); keyRef.current = null; setGone(true); } // template terpilih tidak lagi dapat dikirim
    } else if (r.status === 404 && r.error.code === "FEATURE_DISABLED") setOff(true);
    else setLoadErr({ message: r.status === 0 ? "Koneksi terputus. Daftar template belum dimuat." : describeError(r.error), code: r.status === 0 ? null : r.error.code });
  }, [api, conversationId]);
  useEffect(() => { void load(); }, [load]);

  const selected = list?.find((t) => t.id === templateId) ?? null;
  const hv = selected ? fit(header, selected.spec.header) : [];
  const bv = selected ? fit(body, selected.spec.body) : [];
  const th = hv.map((v) => v.trim()); const tb = bv.map((v) => v.trim()); // nilai dipangkas SEBELUM validasi/kirim; server menolak (bukan memangkas) nilai berspasi di tepi
  const check = selected ? validateParamValues(selected.spec, { header: th, body: tb }) : null;
  const placeholder = (vals: string[]) => vals.map((v, i) => (v === "" ? `{{${i + 1}}}` : v)); // pratinjau: parameter yang belum diisi tampil sebagai {{n}}
  const preview = selected ? renderTemplatePreview(selected.components, { header: placeholder(th), body: placeholder(tb) }) : null;
  const buttons = selected ? templateButtonLabels(selected.components) : [];

  const pick = (id: string) => { rotate(); setErr(null); setFlash(null); setGone(false); setTemplateId(id); setHeader([]); setBody([]); };
  const change = (part: "h" | "b", i: number, v: string) => {
    if (!selected) return;
    rotate(); setErr(null); setFlash(null);
    if (part === "h") setHeader((cur) => { const a = fit(cur, selected.spec.header); a[i] = v; return a; });
    else setBody((cur) => { const a = fit(cur, selected.spec.body); a[i] = v; return a; });
  };

  const send = async () => {
    if (busyRef.current || !selected || !check || !check.ok) return;
    busyRef.current = true; setBusy(true); setErr(null); setFlash(null); setGone(false);
    const r = await api<SendResp>("POST", `/api/v1/conversations/${conversationId}/template`, { templateId: selected.id, params: { header: check.values.header, body: check.values.body }, idempotencyKey: getKey() });
    busyRef.current = false;
    if (r.ok) onSentRef.current(); // muat ulang percakapan walau panel sudah ditutup (pesan tercatat di server)
    if (!alive.current) return;
    setBusy(false);
    if (r.ok) {
      // Percobaan berikutnya = pengiriman baru yang DISENGAJA: pilihan template dikosongkan (tombol kirim nonaktif sampai template dipilih lagi) supaya klik kedua
      // tidak diam-diam mengirim pesan kedua (terutama untuk template tanpa parameter, atau saat hasil "belum pasti").
      rotate(); setHeader([]); setBody([]); setTemplateId("");
      const d: Partial<SendResp> = r.data ?? {}; // badan respons 2xx yang tak terbaca ⇒ tampilkan "sedang diproses", bukan TypeError
      const dup = d.duplicate ? " Permintaan yang sama sudah diproses sebelumnya (kunci idempotensi sama): tidak ada pesan ganda." : "";
      if (d.status === "diterima_api") setFlash({ kind: "info", text: `Template diterima Meta (belum berarti sudah sampai ke pelanggan). AI dimatikan untuk percakapan ini.${dup}` });
      else if (d.status === "belum_pasti") setFlash({ kind: "warn", text: `Hasil pengiriman BELUM PASTI — periksa statusnya di percakapan; jangan kirim ulang tanpa memeriksa.${dup}` });
      else if (d.status === "gagal") setFlash({ kind: "error", text: `Pengiriman GAGAL. AI tetap dimatikan.${d.detail ? ` ${d.detail}` : " Lihat alasannya pada pesan."}${dup}` });
      else setFlash({ kind: "info", text: `Template sedang diproses — periksa statusnya di percakapan.${dup}` });
      return;
    }
    if (r.status === 0) { setErr({ message: "Tidak dapat menghubungi server. Tombol kirim aman diulang — kunci idempotensi mencegah pesan ganda.", code: null }); return; } // kunci TIDAK dirotasi
    if (r.status === 404 && r.error.code === "FEATURE_DISABLED") { setOff(true); return; }
    setErr({ message: describeError(r.error), code: r.error.code });
    if (!NO_RELOAD.has(r.error.code)) void load(); // status/WABA/sinkron berubah: daftar dimuat ulang (template yang tak lagi sah hilang dari pilihan)
  };

  if (off) return <p className="small muted" style={{ margin: ".3rem 0" }}>Kirim template <NotAvailable stage={6} /> — fitur ini belum menyala di lingkungan ini.</p>;

  const field = (part: "h" | "b", i: number, v: string) => {
    const id = `tp-${part}-${i}`;
    const trimmed = v.trim();
    const problem = trimmed === "" ? null : paramProblem(trimmed);
    return (
      <div key={id}>
        <label htmlFor={id}>{part === "h" ? `Parameter header {{${i + 1}}}` : `Parameter isi {{${i + 1}}}`}</label>
        <input id={id} type="text" required autoComplete="off" value={v} disabled={busy} aria-invalid={problem !== null} aria-describedby={problem ? `${id}-e` : undefined} onChange={(e) => change(part, i, e.target.value)} />
        {problem && <div id={`${id}-e`} className="small" style={{ color: "var(--bad)" }}>Nilai tidak sah: {problem}.</div>}
      </div>
    );
  };

  return (
    <div role="group" aria-label="Kirim template WhatsApp">
      {loadErr && <Notice kind="error">{loadErr.message}{loadErr.code && loadErr.code !== "UNKNOWN" && <span className="small muted"> (kode {loadErr.code})</span>}</Notice>}
      {gone && <Notice kind="warn">Template yang dipilih tidak lagi ada di daftar yang dapat dikirim (status berubah, dihapus di Meta, atau daftar kedaluwarsa). Pilih template lagi.</Notice>}
      <div style={{ maxHeight: "38vh", overflowY: "auto", paddingRight: ".2rem" }}>
        <div className="row" style={{ alignItems: "flex-end" }}>
          <div style={{ flex: "1 1 260px" }}>
            <label htmlFor="tp-select">Template</label>
            <select id="tp-select" value={templateId} disabled={busy || loading || !list || list.length === 0} onChange={(e) => pick(e.target.value)}>
              <option value="">{loading ? "Memuat daftar…" : "— pilih template —"}</option>
              {list?.map((t) => <option key={t.id} value={t.id}>{`${t.name} · ${t.language} · ${CATEGORY[t.category] ?? t.category}`}</option>)}
            </select>
          </div>
          <div className="auto"><button type="button" className="secondary" disabled={loading || busy} onClick={() => void load()}>{loading ? "Memuat…" : "Muat ulang daftar"}</button></div>
        </div>
        <p className="small muted" style={{ margin: ".25rem 0 0" }}>Hanya template berstatus APPROVED milik WABA channel ini yang tampil. Server memeriksa ulang status dan parameter tepat sebelum kirim.</p>
        {list !== null && list.length === 0 && !loadErr && <Notice kind="info">Belum ada template yang dapat dikirim. Minta admin menyinkronkan daftar template di halaman Channel.</Notice>}
        {selected && (
          <>
            <p className="small muted" style={{ margin: ".25rem 0 0" }}>Disinkronkan {when(selected.syncedAt)} WIB{maxAge !== null ? ` · salinan lebih tua dari ${maxAge} jam tidak dapat dikirim` : ""}.</p>
            {(selected.spec.header > 0 || selected.spec.body > 0) && (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "0 .75rem" }}>
                {hv.map((v, i) => field("h", i, v))}
                {bv.map((v, i) => field("b", i, v))}
              </div>
            )}
            {th.concat(tb).some((v) => v === "") && <p className="small muted" style={{ margin: ".3rem 0 0" }}>Semua parameter wajib diisi; tidak ada yang dikosongkan atau diisi otomatis.</p>}
            <p className="small" style={{ margin: ".5rem 0 .2rem", fontWeight: 600 }}>Pratinjau</p>
            {preview && (
              <div role="group" aria-label="Pratinjau template" style={PREVIEW_STYLE}>
                {preview.header && <div><strong>{preview.header}</strong></div>}
                <div>{preview.body}</div>
                {preview.footer && <div className="small muted">{preview.footer}</div>}
              </div>
            )}
            {buttons.length > 0 && <p className="small muted" style={{ margin: ".25rem 0 0" }}>Tombol (statis, tidak dapat diubah): {buttons.join(" · ")}</p>}
            <p className="small muted" style={{ margin: ".25rem 0 0" }}>Setelah dikirim, teks pratinjau ini (header, isi, footer) disimpan sebagai isi pesan; nilai parameter tidak dicatat di audit.</p>
          </>
        )}
      </div>
      {err && <Notice kind="error">{err.message}{err.code && err.code !== "UNKNOWN" && <span className="small muted"> (kode {err.code})</span>}</Notice>}
      {flash && <Notice kind={flash.kind}>{flash.text}</Notice>}
      <div className="cfoot">
        <span className="small muted">Template boleh dikirim di luar jendela 24 jam. Template tidak membuka jendela layanan. Mengirim template mematikan AI pada percakapan ini (seperti membalas manual).</span>
        <button type="button" disabled={busy || loading || !selected || !check || !check.ok} onClick={() => void send()}>{busy ? "Mengirim…" : "Kirim template"}</button>
      </div>
    </div>
  );
}
