"use client";
/**
 * Inbox tim (Tahap 3). Semua keputusan izin ada di SERVER; tombol di sini hanya mencerminkan `can` dari server (bukan penjaga).
 * Pembaruan tampilan = polling (ADR-0009): setiap putaran memanggil /inbox/changes (izin diperiksa server tiap panggilan), jeda otomatis
 * saat tab tersembunyi, backoff bila galat, pulih penuh (resync) setelah koneksi kembali. Isi pesan/nama berkas dirender sebagai TEKS
 * (React meng-escape) — tidak ada innerHTML. Penanda jujur: status AI dan asal pesan AI mengikuti BUKTI dari server (ADR-0043), bukan teks tetap; hasil kirim "belum pasti" tidak disembunyikan.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Badge, NotAvailable } from "./ui";
import { Avatar, Icon } from "./icons";
import { Notice, describeError, useApi, useCsrf } from "./client";
import { ChatLabelsPanel, ChatPipelinePanel, LabelChips, type LabelChipData } from "./chat-label-pipeline";
import { TemplateSender } from "./template-sender";
import { FollowUpPanel } from "./follow-up-panel";
import { FOLLOW_UP_INBOX_FILTERS, type FollowUpInboxFilter } from "@/modules/follow-up/view-types"; // berkas MURNI tanpa impor lain (Tahap 6 PR B2): nilai filter yang SAMA dengan yang divalidasi server
import { aiOriginBadge, type AiOrigin } from "@/modules/inbox/ai-status"; // modul MURNI (tanpa kode server): teks lencana dihitung dari BUKTI yang dikirim server (ADR-0043)

type Badged = "ok" | "warn" | "bad" | "sample" | "na" | undefined;
export type Item = {
  id: string; channelId: string; channelName: string; contactName: string | null; identity: string | null; lastMessageAt: string | null;
  preview: { text: string | null; type: string; direction: string; source: string; status: string | null } | null;
  unread: number; aiStatus: "aktif" | "off"; aiOffReason: string | null; aiLabel: string; aiVersion: number;
  teamId: string | null; teamName: string | null; assigneeId: string | null; assigneeName: string | null; assignVersion: number;
  escalated: boolean; strayLead: boolean; reviewFlag: string | null; windowOpen: boolean; changeAt: string;
  /** Tahap 5: label aktif yang boleh dilihat pengguna. */
  labels?: LabelChipData[];
  pinned: boolean; markedUnread: boolean; match: string | null; // per pengguna (ADR-0035)
};
type Nav = {
  totals: { all: number; mine: number; unassigned: number; unread: number; escalated: number; strayLead: number; review: number };
  channels: { id: string; name: string; count: number; unread: number; connection: { status: string; mode: string | null } }[];
  teams: { id: string; name: string; count: number }[];
  killSwitches: { scopeType: string; scopeRef: string; reason: string | null; engagedAt: string | null }[];
  /** Tahap 6 PR B2: flag `follow_up` dihitung SERVER (respons nav). Mati/tidak ada ⇒ chip filter follow-up "Belum tersedia" dan parameter `followUp` tidak pernah dikirim; nav belum dimuat ⇒ chip nonaktif TANPA tulisan "Belum tersedia" (belum diketahui, bukan mati). */
  followUpEnabled?: boolean;
};
type Msg = { id: string; direction: string; source: string; type: string; rawType: string | null; body: string | null; status: string | null; errorCategory: string | null; isHistory: boolean; at: string; mediaId: string | null; mediaStatus: string | null; /** Asal pesan AI dari bukti server (job/eskalasi/run); null untuk sumber lain. */ aiOrigin?: AiOrigin | null;
  /** Tahap 6 (ADR-0045): pesan keluar yang dikirim sebagai template WhatsApp (nama/bahasa template; `body` = teks hasil render). Null untuk pesan biasa. */ templateName?: string | null; templateLanguage?: string | null };
type Note = { id: string; body: string; authorId: string; at: string };
type Thread = { messages: Msg[]; notes: Note[]; hasMore: boolean; hasNewer?: boolean; around?: string | null; before: string | null };
type Match = { id: string; at: string; direction: string; snippet: string };
type MatchResult = { query: string; total: number; matches: Match[] };
type Detail = {
  conversation: Item;
  contact: { id: string; publicRef: string; displayName: string | null; identities: { type: string; value: string }[] };
  leadSources: { sourceType: string | null; sourceId: string | null; sourceUrl: string | null; headline: string | null; at: string | null }[];
  otherChannels: Item[];
  ai: { status: "aktif" | "off"; reason: string | null; version: number; boundaryAt: string | null; label: string; connected: boolean; realConfigured: boolean; state: string; note: string | null; tone: Badged };
  window: { open: boolean; reason: string; closesAt: string | null; message: string };
  escalations: { id: string; kind: string; reason: string; routed: boolean; failure: string | null; team: string | null; summary: { fields: Record<string, string>; pemicu: string; status: string; tag: string; prioritas: string; catatan: string }; intro: { status: string; skipReason: string | null }; notify: { status: string; skipReason: string | null; n: number }[]; at: string | null }[];
  jobs: { id: string; kind: string; status: string; reason: string | null; aiVersion: number; at: string | null }[];
  aiEvents: { from: string; to: string; reason: string | null; version: number; actor: string | null; at: string | null }[];
  activity: { action: string; actor: string | null; result: string; at: string | null }[];
  routing: { teams: { id: string; name: string; members: { id: string; name: string }[] }[]; allTeams: { id: string; name: string }[] };
  can: { reply: boolean; note: boolean; ai: boolean; assign: boolean; transfer: boolean; label?: boolean; labelView?: boolean; pipeline?: boolean; /** Tahap 6: izin `template.send` pada percakapan ini (hanya bermakna bila `templatesEnabled`). */ template?: boolean;
    /** Tahap 6 PR B2: izin `followup.control` pada percakapan ini (hanya bermakna bila `followUpEnabled`). Cermin keputusan server; tombol jeda/opt-out hanya tampil bila true. */ followup?: boolean };
  /** Tahap 6 PR B2: flag `follow_up` (default MATI; terpisah dari `template_whatsapp`). Mati/tidak ada ⇒ panel follow-up "Belum tersedia" dan tanpa permintaan jaringan; server tetap menjawab 404 FEATURE_DISABLED. */
  followUpEnabled?: boolean;
  labelsEnabled?: boolean;
  /** Tahap 6: flag `template_whatsapp` (default MATI; terpisah dari `follow_up`). Mati ⇒ tab Template "Belum tersedia" dan tanpa permintaan jaringan; server tetap menjawab 404 FEATURE_DISABLED. */
  templatesEnabled?: boolean;
};
type QuickReply = { id: string; title: string; text: string };
type Scope = { kind: "all" } | { kind: "mine" } | { kind: "none" } | { kind: "channel"; id: string } | { kind: "team"; id: string };
type Filters = { scope: Scope; unread: boolean; ai: "" | "aktif" | "off"; escalated: boolean; stray: boolean; review: boolean; /** Tahap 6 PR B2: filter follow-up (kosong = tidak disaring). */ followUp: "" | FollowUpInboxFilter; q: string };
/** Label chip filter follow-up; kuncinya = `FOLLOW_UP_INBOX_FILTERS` (tipe Record memaksa setiap nilai punya label). */
const FU_FILTER_LABEL: Record<FollowUpInboxFilter, string> = { terjadwal: "Follow-up terjadwal", optout: "Opt-out follow-up" };
/** Keadaan flag follow_up menurut nav server: `memuat` (nav belum tiba/gagal) ≠ `mati` (server menyatakan mati). */
type FollowUpFilterState = "memuat" | "nyala" | "mati";

const SOURCE: Record<string, [string, Badged]> = { pelanggan: ["Pelanggan", undefined], te_one: ["TE One", "ok"], whatsapp_business_app: ["WhatsApp Business App", "warn"], history: ["History", "na"], follow_up: ["Follow-up otomatis", "ok"] }; // sumber `ai` TIDAK dipetakan di sini: lencananya dari bukti asal pesan (`aiOriginBadge`), bukan label tetap "simulasi"
const STATUS: Record<string, [string, Badged]> = {
  diproses: ["Sedang dikirim / belum pasti", "warn"], diterima_api: ["Diterima Meta", undefined], terkirim: ["Terkirim", undefined], diterima: ["Diterima", "ok"], dibaca: ["Dibaca", "ok"], gagal: ["Gagal", "bad"], belum_pasti: ["BELUM PASTI", "warn"],
};
const JOB_STATUS: Record<string, string> = {
  menunggu: "Menunggu giliran (dapat dibatalkan)", diproses: "Sedang diproses", dikirim: "Sedang dikirim / belum pasti — sudah ke Meta, TIDAK dapat dibatalkan", selesai: "Selesai terkirim",
  dibatalkan: "Dibatalkan (tidak ada pesan terkirim)", gagal: "Gagal", belum_pasti: "BELUM PASTI — hasil kirim tidak dapat dipastikan", ditahan: "Ditahan",
};
const KS_LABEL: Record<string, string> = { global: "GLOBAL", channel: "Channel", feature: "Fitur", chat: "Chat" };
const POLL_MS = 4000;
const OVERLAP_MS = 2000;

export const timeLabel = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString("id-ID", { timeZone: "Asia/Jakarta", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "—");

/** `followUpOn` = flag `follow_up` menyala MENURUT NAV server: parameter `followUp` hanya dikirim bila ya (filter yang tertinggal saat flag dimatikan tidak boleh menghasilkan 404 FEATURE_DISABLED di setiap muat; U-05). */
function listQuery(f: Filters, o: { limit: number; cursor?: string | null; followUpOn: boolean }) {
  const p = new URLSearchParams();
  if (f.scope.kind === "mine") p.set("assignee", "me");
  if (f.scope.kind === "none") p.set("assignee", "none");
  if (f.scope.kind === "channel") p.set("channelId", f.scope.id);
  if (f.scope.kind === "team") p.set("teamId", f.scope.id);
  if (f.unread) p.set("unread", "1");
  if (f.ai) p.set("aiStatus", f.ai);
  if (f.escalated) p.set("escalated", "1");
  if (f.stray) p.set("strayLead", "1");
  if (f.review) p.set("review", "1");
  if (f.followUp && o.followUpOn) p.set("followUp", f.followUp);
  if (f.q.trim()) p.set("q", f.q.trim());
  p.set("limit", String(o.limit));
  if (o.cursor) p.set("cursor", o.cursor);
  return p.toString();
}

export function InboxApp() {
  const api = useApi();
  const [nav, setNav] = useState<Nav | null>(null);
  const [filters, setFilters] = useState<Filters>({ scope: { kind: "all" }, unread: false, ai: "", escalated: false, stray: false, review: false, followUp: "", q: "" });
  const [items, setItems] = useState<Item[]>([]);
  const [total, setTotal] = useState(0);
  const [cursor, setCursor] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [thread, setThread] = useState<Thread | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [live, setLive] = useState<"ok" | "putus">("ok");
  const [loading, setLoading] = useState(true);

  // Tahap 5: tautan "buka chat" dari pipeline memakai /inbox?c=<id>. Hanya dibaca SEKALI saat dimuat; server tetap memeriksa akses (tanpa akses ⇒ 404 yang ditampilkan sebagai galat).
  useEffect(() => { const c = new URLSearchParams(window.location.search).get("c"); if (c && /^[0-9a-f-]{36}$/i.test(c)) setSelected(c); }, []);

  const filtersRef = useRef(filters); filtersRef.current = filters;
  const followUpOnRef = useRef(false); followUpOnRef.current = !!nav?.followUpEnabled; // diperbarui saat render (pola filtersRef): `loadList` tidak pernah mengirim `followUp` sebelum nav menyatakan flag menyala
  const selectedRef = useRef(selected); selectedRef.current = selected;
  const itemsLenRef = useRef(0); itemsLenRef.current = items.length;
  const sinceRef = useRef<string | null>(null);
  const failRef = useRef(0);
  const reqSeq = useRef(0);

  const loadNav = useCallback(async () => { const r = await api<Nav>("GET", "/api/v1/inbox/nav"); if (r.ok) setNav(r.data); else if (r.status !== 0) setError(describeError(r.error)); }, [api]);

  /** Memuat ulang daftar sebanyak yang sudah tampil (maks. 100) — hasilnya MENGGANTI daftar (tanpa duplikasi; filter selalu benar). */
  const loadList = useCallback(async (keepExtent = false) => {
    const seq = ++reqSeq.current;
    const limit = keepExtent ? Math.min(Math.max(itemsLenRef.current, 30), 100) : 30;
    const r = await api<{ items: Item[]; total: number; nextCursor: string | null }>("GET", `/api/v1/inbox/conversations?${listQuery(filtersRef.current, { limit, followUpOn: followUpOnRef.current })}`);
    if (seq !== reqSeq.current) return; // jawaban usang dari filter sebelumnya diabaikan
    if (r.ok) { setItems(dedupe(r.data.items)); setTotal(r.data.total); setCursor(r.data.nextCursor); setError(null); } else if (r.status !== 0) setError(describeError(r.error));
    setLoading(false);
  }, [api]);

  const loadMore = async () => {
    if (!cursor) return;
    const r = await api<{ items: Item[]; total: number; nextCursor: string | null }>("GET", `/api/v1/inbox/conversations?${listQuery(filters, { limit: 30, cursor, followUpOn: !!nav?.followUpEnabled })}`);
    if (r.ok) { setItems((cur) => dedupe([...cur, ...r.data.items])); setCursor(r.data.nextCursor); setTotal(r.data.total); }
  };

  const threadRef = useRef<HTMLElement>(null);
  const aroundRef = useRef<string | null>(null); // hasil pencarian pesan yang sedang dilompati: polling memuat ulang jendela yang SAMA, bukan pesan terbaru
  const loadSeq = useRef(0); // hanya pemuatan TERAKHIR yang boleh menulis state (jawaban basi dari lompatan/polling sebelumnya diabaikan)
  const loadConversation = useCallback(async (id: string) => {
    const around = aroundRef.current; const mySeq = ++loadSeq.current;
    const [d, t] = await Promise.all([api<Detail>("GET", `/api/v1/conversations/${id}`), api<Thread>("GET", `/api/v1/conversations/${id}/messages?limit=100${around ? `&around=${encodeURIComponent(around)}` : ""}`)]);
    if (selectedRef.current !== id || mySeq !== loadSeq.current) return;
    if (d.ok && t.ok) { setDetail(d.data); setThread(t.data); } else { setDetail(null); setThread(null); setError(!d.ok ? describeError(d.error) : !t.ok ? describeError(t.error) : null); }
  }, [api]);

  // Layar sempit (kolom bertumpuk): pilih percakapan → gulir ke isi percakapan.
  useEffect(() => { if (selected && detail && window.matchMedia("(max-width: 860px)").matches) threadRef.current?.scrollIntoView({ block: "start" }); }, [selected, detail?.conversation.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const readInflight = useRef<Promise<unknown> | null>(null); // "Tandai belum dibaca" menunggu pembacaan otomatis yang masih berjalan agar tidak dibatalkan olehnya
  const unreadingRef = useRef(false);
  const markRead = useCallback(async (id: string) => { const p = api("POST", `/api/v1/conversations/${id}/read`, {}); readInflight.current = p; await p; if (readInflight.current === p) readInflight.current = null; }, [api]);

  // muat ulang saat filter berubah (dengan debounce untuk pencarian)
  useEffect(() => { setLoading(true); const t = setTimeout(() => void loadList(false), filters.q ? 300 : 0); return () => clearTimeout(t); }, [filters, loadList]);
  useEffect(() => { void loadNav(); }, [loadNav]);
  // U-05: nav menyatakan flag follow_up MATI (mis. dimatikan Super Admin saat filter terpilih) ⇒ filter follow-up dilepas, jadi daftar dimuat ulang tanpa parameter itu dan chip nonaktif tidak menyisakan filter yang tak dapat dimatikan.
  useEffect(() => { if (nav && !nav.followUpEnabled && filters.followUp) setFilters((f) => (f.followUp ? { ...f, followUp: "" } : f)); }, [nav, filters.followUp]);
  useEffect(() => { aroundRef.current = null; if (selected) { setDetail(null); setThread(null); void loadConversation(selected); void markRead(selected).then(() => { void loadList(true); void loadNav(); }); } else { setDetail(null); setThread(null); } }, [selected, loadConversation, markRead, loadList, loadNav]);

  // ── Polling (ADR-0009) ──
  useEffect(() => {
    let stop = false; let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      if (stop) return;
      if (document.hidden) { timer = setTimeout(tick, POLL_MS); return; }
      const since = sinceRef.current ? new Date(new Date(sinceRef.current).getTime() - OVERLAP_MS).toISOString() : null;
      const r = await api<{ serverTime: string; items: Item[]; truncated: boolean; resync: boolean; killSwitches: Nav["killSwitches"] }>("GET", `/api/v1/inbox/changes${since ? `?since=${encodeURIComponent(since)}` : ""}`);
      if (stop) return;
      if (!r.ok) {
        failRef.current++; setLive("putus");
        if (r.status === 401) { window.location.href = "/login"; return; }
        timer = setTimeout(tick, Math.min(30000, POLL_MS * 2 ** Math.min(failRef.current, 3)));
        return;
      }
      const recovered = failRef.current > 0; failRef.current = 0; setLive("ok");
      const first = sinceRef.current === null; sinceRef.current = r.data.serverTime;
      // Kill switch dibawa oleh umpan perubahan: spanduk muncul/hilang dalam satu putaran polling, tidak bergantung pada ada-tidaknya pesan baru.
      const ks = r.data.killSwitches;
      if (ks) setNav((n) => (n && JSON.stringify(n.killSwitches) !== JSON.stringify(ks) ? { ...n, killSwitches: ks } : n));
      if (r.data.resync || r.data.truncated || recovered) { void loadList(true); void loadNav(); if (selectedRef.current) void loadConversation(selectedRef.current); }
      else if (r.data.items.length > 0) {
        void loadList(true); void loadNav();
        const sel = selectedRef.current;
        if (sel && r.data.items.some((i) => i.id === sel)) { void loadConversation(sel); if (!unreadingRef.current) void markRead(sel); }
      }
      void first;
      timer = setTimeout(tick, POLL_MS);
    };
    const onVisible = () => { if (!document.hidden) { if (timer) clearTimeout(timer); sinceRef.current = null; void tick(); } };
    const onOnline = () => { if (timer) clearTimeout(timer); sinceRef.current = null; void tick(); };
    void tick();
    document.addEventListener("visibilitychange", onVisible); window.addEventListener("online", onOnline);
    return () => { stop = true; if (timer) clearTimeout(timer); document.removeEventListener("visibilitychange", onVisible); window.removeEventListener("online", onOnline); };
  }, [api, loadList, loadNav, loadConversation, markRead]);

  /** Lompat ke pesan hasil pencarian (id) atau kembali ke pesan terbaru (null) tanpa menampilkan layar kosong. */
  const jumpTo = useCallback((messageId: string | null) => { aroundRef.current = messageId; if (selectedRef.current) void loadConversation(selectedRef.current); }, [loadConversation]);
  /** "Tandai belum dibaca": percakapan ditutup agar pembacaan otomatis tidak langsung menghapus penandanya. */
  const markUnread = useCallback(async (id: string) => {
    unreadingRef.current = true;
    let r;
    try { await readInflight.current; r = await api("POST", `/api/v1/conversations/${id}/unread`, {}); } finally { unreadingRef.current = false; }
    if (!r.ok) { setError(describeError(r.error)); return; }
    setSelected(null); void loadList(true); void loadNav();
    // fokus keyboard kembali ke item di daftar (panel percakapan yang memegang fokus sudah ditutup)
    setTimeout(() => document.querySelector<HTMLElement>(`.convlist [data-cid="${CSS.escape(id)}"]`)?.focus(), 200);
  }, [api, loadList, loadNav]);

  const refreshAll = useCallback(() => { void loadList(true); void loadNav(); if (selectedRef.current) void loadConversation(selectedRef.current); }, [loadList, loadNav, loadConversation]);

  return (
    <div className="inbox-root">
      {nav && nav.killSwitches.length > 0 && <KillBanner ks={nav.killSwitches} />}
      {live === "putus" && <Notice kind="warn">Koneksi pembaruan terputus — mencoba lagi otomatis. Data yang tampil mungkin belum terbaru.</Notice>}
      {error && <Notice kind="error">{error}</Notice>}
      <div className="inbox-grid">
        <NavPane nav={nav} filters={filters} setFilters={setFilters} />
        <ListPane items={items} total={total} loading={loading} hasMore={!!cursor} onMore={loadMore} selected={selected} onSelect={setSelected} filters={filters} setFilters={setFilters} followUp={nav ? (nav.followUpEnabled ? "nyala" : "mati") : "memuat"} />
        <section className="inbox-thread card" aria-label="Isi percakapan" ref={threadRef}>
          {!selected && <div className="thread-empty"><div><div className="glyph"><Icon name="chat" /></div><strong>Pilih percakapan untuk mulai</strong><p className="small muted" style={{ margin: ".25rem 0 0" }}>Pesan dan detail pelanggan akan tampil di sini.</p></div></div>}
          {selected && !detail && <div className="thread-empty"><p className="muted">Memuat percakapan…</p></div>}
          {selected && detail && thread && <ThreadPane detail={detail} thread={thread} onChanged={refreshAll} onJump={jumpTo} onMarkUnread={() => void markUnread(selected)} />}
        </section>
        {selected && detail && <InfoPane detail={detail} onChanged={refreshAll} onOpen={setSelected} />}
      </div>
    </div>
  );
}

function dedupe(list: Item[]): Item[] { const m = new Map<string, Item>(); for (const i of list) m.set(i.id, i); return [...m.values()]; }

function KillBanner({ ks }: { ks: Nav["killSwitches"] }) {
  return (
    <div className="notice error" role="alert" aria-label="Kill switch aktif">
      <strong>Otomatisasi DIHENTIKAN oleh kill switch.</strong> Tidak ada balasan otomatis yang dikirim pada cakupan berikut; kill switch tidak pernah menyala kembali sendiri.
      <ul style={{ margin: ".3rem 0 0 1.2rem" }}>{ks.map((k) => <li key={`${k.scopeType}:${k.scopeRef}`}>{KS_LABEL[k.scopeType] ?? k.scopeType}{k.scopeRef ? ` · ${k.scopeRef.length > 24 ? k.scopeRef.slice(0, 8) + "…" : k.scopeRef}` : ""}{k.reason ? ` — ${k.reason}` : ""}</li>)}</ul>
    </div>
  );
}

function connBadge(c: Nav["channels"][number]["connection"]) {
  if (c.status === "terverifikasi") return c.mode === "nyata" ? <Badge kind="ok">Terverifikasi (nyata)</Badge> : <Badge kind="sample">Terverifikasi — SIMULASI</Badge>;
  if (c.status === "gagal") return <Badge kind="bad">Pemeriksaan gagal</Badge>;
  if (c.status === "belum_dikonfigurasi") return <Badge kind="na">Belum dikonfigurasi</Badge>;
  return <Badge kind="warn">Belum diperiksa</Badge>;
}

function NavPane({ nav, filters, setFilters }: { nav: Nav | null; filters: Filters; setFilters: (f: Filters) => void }) {
  const set = (scope: Scope) => setFilters({ ...filters, scope });
  const is = (s: Scope) => JSON.stringify(filters.scope) === JSON.stringify(s);
  const Btn = ({ s, label, n, unread, icon }: { s: Scope; label: string; n?: number; unread?: number; icon: string }) => (
    <button type="button" className={`navbtn${is(s) ? " active" : ""}`} aria-pressed={is(s)} onClick={() => set(s)}>
      <span className="l"><Icon name={icon} /><span>{label}</span></span>
      <span className="r">{unread ? <span className="count" title={`${unread} belum dibaca`}>{unread}</span> : null}<span className="muted small">{n ?? ""}</span></span>
    </button>
  );
  const paused = new Set((nav?.killSwitches ?? []).filter((k) => k.scopeType === "channel").map((k) => k.scopeRef));
  return (
    <nav className="inbox-nav card" aria-label="Navigasi inbox">
      <div className="sec" style={{ marginTop: 0 }}>Inbox</div>
      <Btn s={{ kind: "all" }} label="Semua percakapan" n={nav?.totals.all} unread={nav?.totals.unread} icon="inbox" />
      <Btn s={{ kind: "mine" }} label="Ditugaskan ke saya" n={nav?.totals.mine} icon="user" />
      <Btn s={{ kind: "none" }} label="Belum ditugaskan" n={nav?.totals.unassigned} icon="users" />
      <div className="sec">Channel</div>
      {nav?.channels.map((c) => (
        <div key={c.id}>
          <Btn s={{ kind: "channel", id: c.id }} label={c.name} n={c.count} unread={c.unread} icon="whatsapp" />
          <div className="small chan-meta">{connBadge(c.connection)}{paused.has(c.id) && <Badge kind="bad">Otomatisasi dijeda</Badge>}</div>
        </div>
      ))}
      {nav && nav.channels.length === 0 && <p className="small muted">Belum ada percakapan pada channel yang dapat Anda akses.</p>}
      <div className="sec">Tim / antrian</div>
      {nav?.teams.map((t) => <Btn key={t.id} s={{ kind: "team", id: t.id }} label={t.name} n={t.count} icon="team" />)}
      {nav && nav.teams.length === 0 && <p className="small muted">Belum ada percakapan yang masuk antrian tim.</p>}
    </nav>
  );
}

function ListPane({ items, total, loading, hasMore, onMore, selected, onSelect, filters, setFilters, followUp }: { items: Item[]; total: number; loading: boolean; hasMore: boolean; onMore: () => void; selected: string | null; onSelect: (id: string) => void; filters: Filters; setFilters: (f: Filters) => void; followUp: FollowUpFilterState }) {
  return (
    <section className="inbox-list card" aria-label="Daftar percakapan">
      <div className="list-head">
        <label className="sr" htmlFor="ib-q">Cari nama, nomor, atau isi pesan</label>
        <div className="searchbox"><Icon name="search" /><input id="ib-q" type="search" placeholder="Cari nama, nomor, atau isi pesan…" title="Isi pesan dicari mulai 3 karakter" value={filters.q} onChange={(e) => setFilters({ ...filters, q: e.target.value })} /></div>
        <div className="chips" role="group" aria-label="Filter">
          <Chip on={filters.unread} onClick={() => setFilters({ ...filters, unread: !filters.unread })}>Belum dibaca</Chip>
          <Chip on={filters.ai === "aktif"} onClick={() => setFilters({ ...filters, ai: filters.ai === "aktif" ? "" : "aktif" })}>AI Aktif</Chip>
          <Chip on={filters.ai === "off"} onClick={() => setFilters({ ...filters, ai: filters.ai === "off" ? "" : "off" })}>AI Off</Chip>
          <Chip on={filters.escalated} onClick={() => setFilters({ ...filters, escalated: !filters.escalated })}>Eskalasi</Chip>
          <Chip on={filters.stray} onClick={() => setFilters({ ...filters, stray: !filters.stray })}>Lead nyasar</Chip>
          <Chip on={filters.review} onClick={() => setFilters({ ...filters, review: !filters.review })}>Perlu ditinjau</Chip>
          {FOLLOW_UP_INBOX_FILTERS.map((k) => followUp === "nyala"
            ? <Chip key={k} on={filters.followUp === k} onClick={() => setFilters({ ...filters, followUp: filters.followUp === k ? "" : k })}>{FU_FILTER_LABEL[k]}</Chip>
            // Flag mati: chip nonaktif bertanda "Belum tersedia" dan TIDAK mengubah filter. Nav belum dimuat: tetap nonaktif tetapi TANPA tulisan itu (keadaan flag belum diketahui). Parameter `followUp` tidak dikirim selama flag tidak terbukti menyala.
            : <button key={k} type="button" className="chip" disabled aria-disabled="true">{FU_FILTER_LABEL[k]}{followUp === "mati" ? " · Belum tersedia" : ""}</button>)}
        </div>
      </div>
      <div className="list-count">{loading ? "Memuat…" : `${total} percakapan`}</div>
      <div className="list-scroll">
        <ul className="convlist">
          {items.map((i) => (
            <li key={i.id}>
              <button type="button" data-cid={i.id} className={`conv${selected === i.id ? " active" : ""}${i.unread || i.markedUnread ? " unread" : ""}`} onClick={() => onSelect(i.id)} aria-current={selected === i.id}>
                <Avatar name={i.contactName ?? i.identity} size="lg" />
                <span style={{ minWidth: 0 }}>
                  <span className="top"><strong><Icon name="whatsapp" />{i.contactName ?? "Tanpa nama"}{i.pinned && <span title="Disematkan"><Icon name="pin" className="pin-ic" /><span className="sr">Disematkan</span></span>}</strong><span className="time">{timeLabel(i.lastMessageAt)}</span></span>
                  <span className="sub" style={{ display: "block" }}>{i.identity ?? "—"} · {i.channelName}</span>
                  <span className="prev-row">
                    <span className={`pill ${i.aiStatus === "aktif" ? "ai-on" : "ai-off"}`}>{i.aiStatus === "aktif" ? "AI Aktif" : "AI Off"}</span>
                    <span className="prev">{i.preview ? <>{i.preview.direction === "keluar" ? "Anda: " : ""}{i.preview.text ?? `[${i.preview.type}]`}</> : <span className="muted">Belum ada pesan</span>}</span>
                    {i.unread > 0 ? <Badge kind="bad">{i.unread} baru</Badge> : i.markedUnread ? <Badge kind="bad">Belum dibaca</Badge> : null}
                  </span>
                  {i.match && <span className="match"><span className="lbl">Cocok di pesan:</span> <Hl text={i.match} term={filters.q} /></span>}
                  <LabelChips labels={i.labels} />
                  <span className="meta">
                    {i.escalated && <Badge kind="bad">Eskalasi</Badge>}
                    {i.strayLead && <Badge kind="warn">Lead nyasar</Badge>}
                    {i.reviewFlag && <span title={reviewReasonText(i.reviewFlag)}><Badge kind="warn">Perlu ditinjau</Badge></span>}
                    {i.teamName && <Badge>{i.teamName}</Badge>}
                    {i.assigneeName && <span className="small muted">PIC: {i.assigneeName}</span>}
                  </span>
                </span>
              </button>
            </li>
          ))}
          {!loading && items.length === 0 && <li className="muted small" style={{ padding: "1.2rem", textAlign: "center" }}>Tidak ada percakapan yang cocok.</li>}
        </ul>
        {hasMore && <div className="list-more"><button type="button" className="secondary" onClick={onMore} style={{ width: "100%" }}>Muat lebih banyak</button></div>}
      </div>
    </section>
  );
}
const Chip = ({ on, onClick, children }: { on: boolean; onClick: () => void; children: string }) => <button type="button" className={`chip${on ? " on" : ""}`} aria-pressed={on} onClick={onClick}>{children}</button>;

/** Menyorot kemunculan kata kunci sebagai elemen React (tanpa innerHTML; pencocokan teks biasa, bukan regex). */
function Hl({ text, term }: { text: string; term: string }) {
  const t = term.trim();
  const lo = text.toLowerCase();
  if (t.length < 2 || lo.length !== text.length) return <>{text}</>;
  const lt = t.toLowerCase(); const out: ReactNode[] = []; let i = 0; let k = 0;
  for (;;) { const j = lo.indexOf(lt, i); if (j < 0) break; if (j > i) out.push(text.slice(i, j)); out.push(<mark key={k++} className="hl">{text.slice(j, j + lt.length)}</mark>); i = j + lt.length; }
  out.push(text.slice(i));
  return <>{out}</>;
}

function MessageBubble({ m, term, focus }: { m: Msg; term?: string; focus?: boolean }) {
  const [src, srcKind] = m.source === "ai" && !m.isHistory ? aiOriginBadge(m.aiOrigin) : (SOURCE[m.isHistory ? "history" : m.source] ?? [m.source, undefined]);
  const [st, stKind] = m.status ? (STATUS[m.status] ?? [m.status, undefined]) : [null, undefined];
  const out = m.direction === "keluar";
  const mediaOk = m.mediaId && m.mediaStatus === "tersimpan";
  return (
    <div id={`msg-${m.id}`} className={`msg ${out ? "out" : "in"}${focus ? " focus" : ""}`}>
      {/* Media PRIVAT yang diautentikasi per permintaan (cookie sesi + izin percakapan): bukan aset publik, jadi optimasi next/image tidak berlaku. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {m.type === "image" && mediaOk && <a href={`/api/v1/media/${m.mediaId}`} target="_blank" rel="noopener noreferrer"><img className="media" src={`/api/v1/media/${m.mediaId}`} alt="Gambar dalam percakapan" /></a>}
      {m.type === "document" && mediaOk && <a href={`/api/v1/media/${m.mediaId}`} target="_blank" rel="noopener noreferrer">Buka dokumen</a>}
      {(m.type === "image" || m.type === "document" || m.type === "audio" || m.type === "video") && !mediaOk && <div className="small"><Badge kind="warn">Media tidak tersedia{m.mediaStatus ? ` (${m.mediaStatus})` : ""}</Badge></div>}
      {m.type === "unsupported" && <div className="small"><Badge kind="warn">Jenis pesan belum didukung{m.rawType ? ` (${m.rawType})` : ""}</Badge></div>}
      {m.body && <div className="body">{term ? <Hl text={m.body} term={term} /> : m.body}</div>}
      <div className="mfoot">
        <span>{timeLabel(m.at)}</span>
        <Badge kind={srcKind}>{src}</Badge>
        {out && m.templateName && <Badge><span title={m.templateLanguage ? `Bahasa template: ${m.templateLanguage}` : undefined}>Template: {m.templateName}</span></Badge>}
        {out && st && <Badge kind={stKind}>{st}</Badge>}
        {m.status === "gagal" && m.errorCategory && <span>({m.errorCategory})</span>}
      </div>
    </div>
  );
}

function ThreadPane({ detail, thread, onChanged, onJump, onMarkUnread }: { detail: Detail; thread: Thread; onChanged: () => void; onJump: (messageId: string | null) => void; onMarkUnread: () => void }) {
  const api = useApi();
  const c = detail.conversation;
  const merged = useMemo(() => {
    const all = [...thread.messages.map((m) => ({ t: m.at, kind: "m" as const, m })), ...thread.notes.map((n) => ({ t: n.at, kind: "n" as const, n }))];
    return all.sort((a, b) => a.t.localeCompare(b.t));
  }, [thread]);
  const bodyRef = useRef<HTMLDivElement>(null);
  const lastId = merged.at(-1)?.kind === "m" ? (merged.at(-1) as { m: Msg }).m.id : (merged.at(-1) as { n: Note } | undefined)?.n.id;
  // Gulir KONTAINER pesan ke yang terbaru (bukan scrollIntoView, yang dapat menggeser seluruh halaman). Saat melompat ke hasil pencarian, jangan ke bawah.
  useEffect(() => { const el = bodyRef.current; if (el && !thread.around) el.scrollTop = el.scrollHeight; }, [lastId, c.id, thread.around]);

  // ── Cari pesan di percakapan ini (ADR-0035) ──
  const [searchOpen, setSearchOpen] = useState(false);
  const [sq, setSq] = useState("");
  const [res, setRes] = useState<MatchResult | null>(null);
  const [idx, setIdx] = useState(0);
  const [sErr, setSErr] = useState<string | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const seq = useRef(0);
  const [pinBusy, setPinBusy] = useState(false);
  const resetSearch = useCallback(() => { seq.current++; setSearchOpen(false); setSq(""); setRes(null); setIdx(0); setSErr(null); setFocusId(null); }, []);
  useEffect(() => { resetSearch(); }, [c.id, resetSearch]);
  useEffect(() => {
    const term = sq.trim();
    if (term.length < 2) { seq.current++; setRes(null); setSErr(null); setFocusId(null); return; }
    const my = ++seq.current;
    const t = setTimeout(async () => {
      const r = await api<MatchResult>("GET", `/api/v1/conversations/${c.id}/messages/search?q=${encodeURIComponent(term)}`);
      if (my !== seq.current) return; // jawaban usang diabaikan
      if (r.ok) { setRes(r.data); setIdx(0); setSErr(null); } else { setRes(null); setSErr(r.status !== 0 ? describeError(r.error) : "Koneksi terputus. Ketik ulang kata kunci untuk mencoba lagi."); }
    }, 300);
    return () => clearTimeout(t);
  }, [sq, c.id, api]);
  const target = res && res.matches.length > 0 ? res.matches[Math.min(idx, res.matches.length - 1)] : null;
  const loadedIds = useMemo(() => new Set(thread.messages.map((m) => m.id)), [thread.messages]);
  useEffect(() => {
    if (!target) { setFocusId(null); return; }
    setFocusId(target.id);
    if (!loadedIds.has(target.id)) onJump(target.id); // pesan di luar 100 pesan yang dimuat: ambil jendela di sekitarnya
  }, [target?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const scrolledKey = useRef<string | null>(null); // gulir ke pesan fokus hanya saat fokus/jendela berubah, bukan tiap muat ulang (polling, kirim balasan, sematan)
  useEffect(() => {
    if (!focusId) { scrolledKey.current = null; return; }
    if (!loadedIds.has(focusId)) return;
    const key = `${focusId}|${thread.around ?? ""}|${res?.query ?? ""}`;
    if (scrolledKey.current === key) return;
    const body = bodyRef.current; const el = body?.querySelector<HTMLElement>(`#msg-${CSS.escape(focusId)}`);
    if (body && el) { scrolledKey.current = key; const cr = body.getBoundingClientRect(); const er = el.getBoundingClientRect(); body.scrollTop += (er.top - cr.top) - (cr.height - er.height) / 2; }
  }, [focusId, loadedIds, thread.around, res?.query]);
  const searchBtnRef = useRef<HTMLButtonElement>(null);
  const closeSearch = () => { const wasJump = !!thread.around; resetSearch(); if (wasJump) onJump(null); setTimeout(() => searchBtnRef.current?.focus(), 0); };
  const step = (d: 1 | -1) => { if (res && res.matches.length > 0) setIdx((i) => (i + d + res.matches.length) % res.matches.length); };
  const [pinLocal, setPinLocal] = useState<boolean | null>(null); // nilai terbaru setelah klik, sampai detail dimuat ulang (klik cepat tidak memakai nilai basi)
  const [actErr, setActErr] = useState<string | null>(null);
  useEffect(() => { setPinLocal(null); }, [c.id, c.pinned]);
  useEffect(() => { setActErr(null); }, [c.id]);
  const pinned = pinLocal ?? c.pinned;
  const togglePin = async () => {
    if (pinBusy) return; setPinBusy(true); setActErr(null);
    const next = !pinned;
    const r = await api("POST", `/api/v1/conversations/${c.id}/pin`, { pinned: next });
    setPinBusy(false);
    if (!r.ok) { setActErr(r.status === 0 ? "Koneksi terputus. Sematan belum tersimpan." : describeError(r.error)); return; }
    setPinLocal(next); onChanged();
  };
  // Mengirim balasan saat sedang di jendela hasil pencarian: kembali ke pesan terbaru agar pesan yang baru dikirim terlihat.
  const afterSent = () => { if (thread.around) { resetSearch(); onJump(null); } onChanged(); };
  const hlTerm = res?.query ?? "";
  return (
    <>
      <header className="thread-head">
        <div className="who">
          <Avatar name={c.contactName ?? c.identity} />
          <div style={{ minWidth: 0 }}><h2><Icon name="whatsapp" />{c.contactName ?? "Tanpa nama"}</h2><div className="small muted">{c.identity ?? "—"} · {c.channelName}</div></div>
        </div>
        <div className="small" style={{ display: "flex", gap: ".35rem", flexWrap: "wrap", alignItems: "center" }}>
          <span className={`pill ${detail.ai.status === "aktif" ? "ai-on" : "ai-off"}`}>{detail.ai.status === "aktif" ? "AI Aktif" : "AI Off"}</span>
          {c.teamName && <Badge>{c.teamName}</Badge>}
          <span className="thread-tools" role="toolbar" aria-label="Alat percakapan">
            <button type="button" ref={searchBtnRef} className="iconbtn" aria-pressed={searchOpen} title="Cari pesan di percakapan ini" aria-label="Cari pesan di percakapan ini" onClick={() => (searchOpen ? closeSearch() : setSearchOpen(true))}><Icon name="search" /></button>
            <button type="button" className="iconbtn" aria-pressed={pinned} disabled={pinBusy} title={pinned ? "Lepas sematan" : "Sematkan percakapan (hanya untuk Anda)"} aria-label="Sematkan percakapan" onClick={() => void togglePin()}><Icon name="pin" /></button>
            <button type="button" className="iconbtn" title="Tandai belum dibaca (hanya untuk Anda)" aria-label="Tandai belum dibaca" onClick={onMarkUnread}><Icon name="mailunread" /></button>
          </span>
        </div>
      </header>
      {searchOpen && (
        <div className="msgsearch" role="search" aria-label="Cari pesan">
          <div className="searchbox"><Icon name="search" /><input type="search" autoFocus aria-label="Kata kunci pesan" placeholder="Cari pesan di percakapan ini…" value={sq} maxLength={100}
            onChange={(e) => setSq(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); step(e.shiftKey ? -1 : 1); } else if (e.key === "Escape") closeSearch(); }} /></div>
          <span className="count" aria-live="polite">{sErr ? "Gagal mencari" : sq.trim().length < 2 ? "Min. 2 karakter" : !res ? "Mencari…" : res.total === 0 ? "Tidak ada hasil" : `${Math.min(idx, res.matches.length - 1) + 1} dari ${res.total}`}</span>
          <button type="button" className="iconbtn" title="Hasil sebelumnya (lebih baru)" aria-label="Hasil sebelumnya" disabled={!res || res.matches.length < 2} onClick={() => step(-1)}><Icon name="chevup" /></button>
          <button type="button" className="iconbtn" title="Hasil berikutnya (lebih lama)" aria-label="Hasil berikutnya" disabled={!res || res.matches.length < 2} onClick={() => step(1)}><Icon name="chevdown" /></button>
          <button type="button" className="iconbtn" title="Tutup pencarian" aria-label="Tutup pencarian" onClick={closeSearch}><Icon name="close" /></button>
        </div>
      )}
      {sErr && searchOpen && <Notice kind="error">{sErr}</Notice>}
      {actErr && <Notice kind="error">{actErr}</Notice>}
      {searchOpen && res && res.total > res.matches.length && <p className="small muted" style={{ margin: ".3rem 1rem 0" }}>Menampilkan {res.matches.length} hasil terbaru dari {res.total}.</p>}
      <div className={`window-bar ${detail.window.open ? "open" : "closed"}`}>
        <span className="l"><Icon name={detail.window.open ? "check" : "lock"} />{detail.window.open ? <Badge kind="ok">Jendela layanan terbuka{detail.window.closesAt ? ` s.d. ${timeLabel(detail.window.closesAt)}` : ""}</Badge> : <Badge kind="bad">Jendela layanan tertutup</Badge>}</span>
        <span className="small">{detail.window.open ? "Pesan bebas boleh dikirim." : !detail.templatesEnabled ? "Pesan bebas diblokir. Template: Belum tersedia." : detail.can.template ? "Pesan bebas diblokir. Gunakan tab Template." : "Pesan bebas diblokir. Anda tidak berizin mengirim template."}</span>
      </div>
      {c.reviewFlag && <Notice kind="warn">{reviewReasonText(c.reviewFlag)} Tinjau lalu tandai selesai. <ReviewButton id={c.id} onDone={onChanged} /></Notice>}
      {thread.around && thread.hasNewer && <div className="jumpbar" role="status"><span>Menampilkan pesan di sekitar hasil pencarian.</span><button type="button" className="secondary" onClick={closeSearch}>Kembali ke pesan terbaru</button></div>}
      <div className="thread-body" role="log" aria-live="polite" aria-label="Pesan" ref={bodyRef}>
        {thread.hasMore && !thread.around && <p className="small muted">Menampilkan {thread.messages.length} pesan terbaru.</p>}
        {merged.length === 0 && <p className="muted">Belum ada pesan.</p>}
        {merged.map((x) => x.kind === "m" ? <MessageBubble key={x.m.id} m={x.m} term={hlTerm} focus={x.m.id === focusId} /> : (
          <div key={x.n.id} className="msg note"><div className="small"><Badge kind="warn">Catatan internal — tidak dikirim ke pelanggan</Badge> {timeLabel(x.n.at)}</div><div className="body">{x.n.body}</div></div>
        ))}
      </div>
      <Composer detail={detail} onSent={afterSent} />
    </>
  );
}

/** Alasan tanda "perlu ditinjau" (nilai = `REVIEW_REASON` di modul conversations-messages; tidak diimpor karena berkas ini komponen klien). */
function reviewReasonText(flag: string): string {
  if (flag === "pesan_terlambat") return "Pesan pelanggan sudah berumur lebih dari 10 menit saat akan diproses otomatis (terlambat tiba, atau sistem sempat tertunda), sehingga otomatisasi TIDAK memprosesnya (D-26).";
  if (flag === "urutan_tidak_pasti") return "Urutan/waktu pesan tidak dapat dipastikan sehingga otomatisasi TIDAK memprosesnya.";
  if (flag === "pesan_beruntun_berulang") return "Pelanggan terus mengirim pesan sehingga jawaban AI berulang kali ditunda dan belum ada jawaban. Silakan lihat percakapan ini dan balas atau ambil alih.";
  // G4I-07 (ADR-0041; G4I07-R04/R06): tanda hanya ada saat AI Aktif. JANGAN menyuruh admin mengaktifkan AI kembali: mematikan lalu menyalakan AI menghapus tanda dan menaikkan batas aktivasi, sehingga pesan lama tidak pernah diproses lagi.
  // Membalas dari inbox = mengambil alih (AI menjadi Off, alasan admin_membalas) dan menghapus tanda (`replyToConversation` → `setAiState`); tanpa membalas, AI tetap Aktif dan menjawab pesan pelanggan berikutnya.
  if (flag === "tidak_terjawab_kill_switch") return "Jawaban AI dibatalkan oleh kill switch sehingga pesan pelanggan ini belum dijawab. Pekerjaan itu TIDAK dijalankan ulang setelah kill switch dilepas, dan tanda ini tidak hilang sendiri. Pilihan: balas sendiri (membalas dari sini mengambil alih percakapan: AI menjadi Off dan tanda ini terhapus), atau biarkan AI tetap Aktif: AI akan menjawab pesan pelanggan berikutnya (status AI tidak berubah), dan pesan lama ini dapat ikut terjawab karena ikut menjadi konteks.";
  if (flag === "kirim_gagal") return "Pengiriman jawaban AI gagal (Meta menolak atau terjadi galat) sehingga pelanggan belum dijawab. Tidak ada percobaan ulang otomatis. Pilihan: balas sendiri (membalas dari sini mengambil alih percakapan: AI menjadi Off dan tanda ini terhapus), atau biarkan AI tetap Aktif: AI akan menjawab pesan pelanggan berikutnya (status AI tidak berubah), dan pesan lama ini dapat ikut terjawab karena ikut menjadi konteks.";
  if (flag === "kirim_belum_pasti") return "Hasil pengiriman jawaban AI tidak pasti (mungkin sudah terkirim, mungkin belum). Periksa status pesan di percakapan sebelum membalas; tidak ada pengiriman ulang otomatis, dan tanda ini tidak hilang sendiri meskipun hasilnya kemudian terbukti terkirim.";
  // D-56 (26 Des 2026; G4R-03; ADR-0041 Tambahan): ditandai, TANPA kirim ulang; status AI tidak diubah.
  if (flag === "tidak_terjawab_konfigurasi_berubah") return "Jawaban AI dibatalkan karena pengaturan AI berubah saat pesan pelanggan menunggu (fitur Jawaban AI dimatikan, versi agent diterbitkan ulang, agent dinonaktifkan, atau agent di channel diganti), sehingga pesan pelanggan ini belum dijawab. Tidak ada balasan dan tidak ada pengiriman ulang otomatis, dan tanda ini tidak hilang sendiri. Pilihan: balas sendiri (membalas dari sini mengambil alih percakapan: AI menjadi Off dan tanda ini terhapus), atau biarkan AI tetap Aktif: AI akan menjawab pesan pelanggan berikutnya (status AI tidak berubah), dan pesan lama ini dapat ikut terjawab karena ikut menjadi konteks.";
  if (flag === "kirim_gagal_sesudah_diterima") return "Meta sempat menerima jawaban AI, lalu melaporkan pengiriman GAGAL, sehingga pelanggan belum dijawab. Tidak ada pengiriman ulang otomatis, dan tanda ini tidak hilang sendiri (juga bila Meta kemudian melaporkan pesan itu diterima). Periksa status pesan di percakapan. Pilihan: balas sendiri (membalas dari sini mengambil alih percakapan: AI menjadi Off dan tanda ini terhapus), atau biarkan AI tetap Aktif: AI akan menjawab pesan pelanggan berikutnya (status AI tidak berubah), dan pesan lama ini dapat ikut terjawab karena ikut menjadi konteks.";
  if (flag === "pengantar_gagal_sesudah_diterima") return "Percakapan ini sudah dieskalasi ke tim (AI Off), tetapi pesan pengantar otomatis untuk pelanggan dilaporkan GAGAL oleh Meta sesudah sempat diterima. Pelanggan mungkin belum tahu bahwa tim akan membalas. Tidak ada pengiriman ulang otomatis; silakan balas pelanggan dari sini. Karena AI sudah Off, membalas TIDAK menghapus tanda ini: tandai sudah ditinjau setelah ditangani.";
  // Tahap 6 PR B1 (ADR-0046 §6): follow-up otomatis (FU-1/FU-2). Ditandai, TANPA kirim ulang; status AI tidak diubah; langkah berikutnya pada periode diam yang sama tidak dikirim.
  if (flag === "follow_up_gagal") return "Pengiriman follow-up otomatis gagal (Meta menolak atau terjadi galat), sehingga pelanggan tidak menerima follow-up itu. Tidak ada percobaan ulang otomatis, dan follow-up berikutnya pada periode diam ini tidak dikirim. Tanda ini tidak hilang sendiri. Periksa status pesan di percakapan lalu tandai sudah ditinjau; membalas dari sini mengambil alih percakapan (AI menjadi Off). Follow-up baru hanya dibuat setelah tanda ini ditandai sudah ditinjau (atau status AI diubah) DAN ada balasan AI berikutnya; selama tanda masih terpasang, percakapan ini tidak dijadwalkan follow-up.";
  if (flag === "follow_up_belum_pasti") return "Hasil pengiriman follow-up otomatis tidak pasti (mungkin sudah terkirim, mungkin belum). Periksa status pesan di percakapan; tidak ada pengiriman ulang otomatis, follow-up berikutnya pada periode diam ini tidak dikirim, dan tanda ini tidak hilang sendiri meskipun hasilnya kemudian terbukti terkirim. Follow-up baru hanya dibuat setelah tanda ini ditandai sudah ditinjau (atau status AI diubah) DAN ada balasan AI berikutnya; selama tanda masih terpasang, percakapan ini tidak dijadwalkan follow-up.";
  return "Percakapan ini ditandai untuk ditinjau.";
}

function ReviewButton({ id, onDone }: { id: string; onDone: () => void }) {
  const api = useApi(); const [busy, setBusy] = useState(false);
  return <button type="button" className="secondary" disabled={busy} onClick={async () => { setBusy(true); await api("POST", `/api/v1/conversations/${id}/review`, {}); setBusy(false); onDone(); }}>Tandai sudah ditinjau</button>;
}

function Composer({ detail, onSent }: { detail: Detail; onSent: () => void }) {
  const csrf = useCsrf(); const api = useApi();
  const c = detail.conversation;
  const [modeState, setMode] = useState<"balas" | "catatan" | "template">("balas");
  // Tahap 6 (ADR-0045): tab Template. Flag `template_whatsapp` mati ⇒ tab nonaktif "Belum tersedia" (hanya untuk yang boleh membalas) dan TANPA permintaan jaringan; menyala tetapi tanpa izin `template.send` ⇒ tab disembunyikan.
  const templateOn = !!detail.templatesEnabled && !!detail.can.template;
  const templateOff = !detail.templatesEnabled && detail.can.reply;
  // Mode efektif = pilihan pengguna bila diizinkan; selain itu mode pertama yang diizinkan (mis. hanya `chat.note` + `template.send` ⇒ bukan formulir balasan yang tak boleh dipakai).
  const modeAllowed = (m: "balas" | "catatan" | "template") => (m === "balas" ? !!detail.can.reply : m === "catatan" ? !!detail.can.note : templateOn);
  const mode = modeAllowed(modeState) ? modeState : (["balas", "catatan", "template"] as const).find(modeAllowed) ?? "balas";
  const [text, setText] = useState(""); const [file, setFile] = useState<File | null>(null);
  const [kind, setKind] = useState<"text" | "image" | "document">("text");
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null); const [info, setInfo] = useState<string | null>(null);
  const [quick, setQuick] = useState<QuickReply[]>([]);
  const keyRef = useRef(crypto.randomUUID()); // kunci idempotensi: tetap sama sampai pengiriman BERHASIL (klik ganda / ulang jaringan aman)
  useEffect(() => { setText(""); setFile(null); setKind("text"); setErr(null); setInfo(null); keyRef.current = crypto.randomUUID(); }, [c.id]);
  useEffect(() => { if (!detail.can.reply) { setQuick([]); return; } void api<{ items: QuickReply[] }>("GET", `/api/v1/conversations/${c.id}/quick-replies`).then((r) => setQuick(r.ok ? r.data.items : [])); }, [api, c.id, detail.can.reply]);

  if (!detail.can.reply && !detail.can.note && !templateOn) return <p className="small muted composer-note">Anda hanya dapat melihat percakapan ini.</p>;

  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || mode === "template") return; // mode Template tidak memakai submit komposer (tombol "Kirim template" ada di panelnya; Enter pada isian tidak mengirim)
    setBusy(true); setErr(null); setInfo(null);
    try {
      if (mode === "catatan") {
        const r = await api("POST", `/api/v1/conversations/${c.id}/notes`, { body: text });
        if (r.ok) { setText(""); setInfo("Catatan internal tersimpan (tidak dikirim ke pelanggan)."); onSent(); } else setErr(describeError(r.error));
        return;
      }
      const f = new FormData();
      f.set("kind", kind); f.set("idempotencyKey", keyRef.current);
      if (kind === "text") f.set("text", text); else { if (text.trim()) f.set("caption", text); if (file) f.set("file", file); }
      const res = await fetch(`/api/v1/conversations/${c.id}/reply`, { method: "POST", credentials: "same-origin", headers: csrf ? { "x-csrf-token": csrf } : {}, body: f });
      const j = await res.json().catch(() => null) as { status?: string; error?: { code: string; message: string }; aiStatus?: string } | null;
      if (res.ok && j) {
        keyRef.current = crypto.randomUUID(); setText(""); setFile(null); setKind("text");
        setInfo(j.status === "diterima_api" ? "Pesan diterima Meta. AI dimatikan untuk percakapan ini." : j.status === "belum_pasti" ? "Hasil pengiriman BELUM PASTI — periksa statusnya di percakapan; jangan kirim ulang tanpa memeriksa." : "Pengiriman GAGAL. AI tetap dimatikan. Lihat alasannya pada pesan.");
        onSent();
      } else setErr(j?.error?.message ?? "Gagal mengirim.");
    } catch { setErr("Tidak dapat menghubungi server. Tombol kirim aman diulang — kunci idempotensi mencegah pesan ganda."); } finally { setBusy(false); }
  };

  const blockedReason = mode === "balas" && !detail.window.open ? detail.window.message : null;
  const tabs = (
    <div className="tabs" role="tablist">
      {detail.can.reply && <button type="button" role="tab" aria-selected={mode === "balas"} className={mode === "balas" ? "tab on" : "tab"} onClick={() => setMode("balas")}>Balas pelanggan</button>}
      {detail.can.note && <button type="button" role="tab" aria-selected={mode === "catatan"} className={mode === "catatan" ? "tab on" : "tab"} onClick={() => setMode("catatan")}>Catatan internal</button>}
      {templateOn && <button type="button" role="tab" aria-selected={mode === "template"} className={mode === "template" ? "tab on" : "tab"} onClick={() => setMode("template")}>Template</button>}
      {templateOff && <button type="button" role="tab" aria-selected={false} aria-disabled="true" disabled className="tab" title="Belum tersedia: fitur template belum menyala di lingkungan ini">Template <NotAvailable /></button>}
    </div>
  );
  // Panel template: BUKAN form bersarang (komposer sudah <form>); kunci `c.id` mengosongkan seluruh isian saat pindah percakapan.
  if (mode === "template") return <form className="composer" onSubmit={send} aria-label="Komposer">{tabs}<TemplateSender key={c.id} conversationId={c.id} onSent={onSent} /></form>;
  return (
    <form className="composer" onSubmit={send} aria-label="Komposer">
      {tabs}
      {blockedReason && <Notice kind="warn">{blockedReason}</Notice>}
      {mode === "catatan" && <p className="small muted" style={{ margin: ".2rem 0 .4rem" }}>Catatan hanya terlihat oleh tim dan <strong>tidak pernah dikirim</strong> ke pelanggan.</p>}
      {mode === "balas" && (
        <div className="row" style={{ alignItems: "center" }}>
          <div><label htmlFor="cp-kind" className="sr">Jenis</label><select id="cp-kind" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}><option value="text">Teks</option><option value="image">Gambar</option><option value="document">PDF / dokumen</option></select></div>
          {quick.length > 0 && <div><label htmlFor="cp-qr" className="sr">Balasan cepat</label><select id="cp-qr" value="" onChange={(e) => { const q = quick.find((x) => x.id === e.target.value); if (q) { setKind("text"); setText(q.text); } }}><option value="">Balasan cepat…</option>{quick.map((q) => <option key={q.id} value={q.id}>{q.title}</option>)}</select></div>}
          {kind !== "text" && <div><label htmlFor="cp-file" className="sr">Berkas</label><input id="cp-file" type="file" accept={kind === "image" ? "image/jpeg,image/png,image/webp" : "application/pdf"} onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></div>}
        </div>
      )}
      <label htmlFor="cp-text" className="sr">{mode === "catatan" ? "Isi catatan" : kind === "text" ? "Isi balasan" : "Keterangan (opsional)"}</label>
      <textarea id="cp-text" rows={3} value={text} maxLength={mode === "catatan" ? 2000 : 4096} onChange={(e) => setText(e.target.value)} placeholder={mode === "catatan" ? "Tulis catatan internal…" : kind === "text" ? "Tulis balasan…" : "Keterangan (opsional)"} />
      {err && <Notice kind="error">{err}</Notice>}
      {info && <Notice kind="info">{info}</Notice>}
      <div className="cfoot">
        <span className="small muted">{mode === "balas" ? "Mengirim balasan mematikan AI pada percakapan ini (tetap Off walau pengiriman gagal)." : ""}</span>
        <button type="submit" disabled={busy || !!blockedReason || (mode === "catatan" ? !text.trim() : kind === "text" ? !text.trim() : !file)}>{busy ? "Mengirim…" : mode === "catatan" ? "Simpan catatan" : "Kirim"}</button>
      </div>
    </form>
  );
}

function InfoPane({ detail, onChanged, onOpen }: { detail: Detail; onChanged: () => void; onOpen: (id: string) => void }) {
  const api = useApi(); const c = detail.conversation;
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false); const [confirm, setConfirm] = useState<null | "aktifkan">(null);
  const [teamId, setTeamId] = useState(c.teamId ?? ""); const [assigneeId, setAssigneeId] = useState(c.assigneeId ?? "");
  const [toTeam, setToTeam] = useState(""); const [note, setNote] = useState(""); const [stray, setStray] = useState(true);
  useEffect(() => { setTeamId(c.teamId ?? ""); setAssigneeId(c.assigneeId ?? ""); setErr(null); setConfirm(null); }, [c.id, c.teamId, c.assigneeId, c.assignVersion, c.aiVersion]);
  const run = async (method: string, path: string, body: unknown) => { setBusy(true); setErr(null); const r = await api(method, path, body); setBusy(false); if (!r.ok) setErr(describeError(r.error)); onChanged(); return r; };
  const members = detail.routing.teams.find((t) => t.id === teamId)?.members ?? [];
  const aiAct = (action: string) => run("POST", `/api/v1/conversations/${c.id}/ai`, { action, expectedVersion: detail.ai.version });

  return (
    <aside className="inbox-info card" aria-label="Informasi percakapan">
      <div className="info-head"><strong><Icon name="log" />Detail</strong></div>
      <section className="info-sec">
      <h3>Status AI</h3>
      <p style={{ margin: ".2rem 0" }}><Badge kind={detail.ai.status === "aktif" ? detail.ai.tone : "na"}>{detail.ai.label}</Badge> <span className="small muted">v{detail.ai.version}</span></p>
      <div className="kv"><div><div className="k">Channel</div><div className="small">{c.channelName}</div></div><div><div className="k">Jendela layanan</div><div className="small">{detail.window.open ? "Terbuka" : "Tertutup"}</div></div></div>
      {detail.ai.status === "aktif" && detail.ai.note && <p className="small muted" style={{ margin: ".2rem 0" }}>{detail.ai.note}</p>}
      {detail.ai.boundaryAt && <p className="small muted" style={{ margin: ".2rem 0" }}>Batas aktivasi ulang: {timeLabel(detail.ai.boundaryAt)} — hanya pesan pelanggan SETELAH batas yang layak diproses.</p>}
      {detail.can.ai ? (
        <div className="row" style={{ marginTop: ".4rem" }}>
          {detail.ai.status === "aktif" ? (
            <>
              <button type="button" disabled={busy} onClick={() => void aiAct("ambil_alih")}>Ambil alih</button>
              <button type="button" className="secondary" disabled={busy} onClick={() => void aiAct("matikan")}>Matikan AI</button>
            </>
          ) : confirm === "aktifkan" ? (
            <>
              <button type="button" disabled={busy} onClick={() => { setConfirm(null); void aiAct("aktifkan"); }}>Ya, aktifkan kembali AI</button>
              <button type="button" className="secondary" onClick={() => setConfirm(null)}>Batal</button>
            </>
          ) : <button type="button" className="secondary" disabled={busy} onClick={() => setConfirm("aktifkan")}>Aktifkan kembali AI</button>}
        </div>
      ) : <p className="small muted">Anda tidak berizin mengubah status AI.</p>}
      {confirm === "aktifkan" && <p className="small muted">AI tidak menyala sendiri. Setelah diaktifkan, hanya pesan pelanggan baru setelah saat ini yang diproses; pesan lama tidak.</p>}
      {detail.escalations.length > 0 && (
        <div className="card" style={{ marginTop: ".5rem" }} aria-label="Eskalasi AI">
          {detail.escalations.slice(0, 1).map((e) => (
            <div key={e.id} className="small">
              <strong>{e.kind === "tidak_ada_respon" ? "Pelanggan diam 24 jam (tanpa pesan)" : e.routed ? `Eskalasi AI → ${e.team ?? "tim"}` : "Eskalasi AI GAGAL dirutekan — tangani manual"}</strong>{" "}
              <span className="muted">{timeLabel(e.at)} · {e.summary.pemicu} · {e.summary.status} · tag {e.summary.tag} · prioritas {e.summary.prioritas}</span>
              {e.kind === "eskalasi" && <div className="muted">Pesan pengantar ke pelanggan: {e.intro.status === "terkirim" ? "terkirim" : e.intro.status === "dilewati" ? `tidak dikirim (${e.intro.skipReason ?? "-"})` : e.intro.status}</div>}
              {e.kind === "eskalasi" && <div className="muted">Notifikasi ke staf tim: {e.notify.length === 0 ? "belum ada / tidak wajib untuk alasan ini" : e.notify.map((n) => `${n.n} ${n.status}${n.skipReason ? ` (${n.skipReason})` : ""}`).join(", ")}</div>}
              <ul style={{ margin: ".3rem 0 0 1rem", padding: 0 }}>
                {Object.entries(e.summary.fields).map(([k, v]) => <li key={k}><span className="muted">{k}:</span> {v}</li>)}
                {e.summary.catatan && e.summary.catatan !== "belum diberikan" && <li><span className="muted">catatan:</span> {e.summary.catatan}</li>}
              </ul>
            </div>
          ))}
        </div>
      )}
      {detail.jobs.length > 0 && (
        <details style={{ marginTop: ".4rem" }}><summary className="small">Pengiriman otomatis (simulasi)</summary>
          <ul className="small" style={{ margin: ".3rem 0 0 1rem", padding: 0 }}>{detail.jobs.map((j) => <li key={j.id}>{JOB_STATUS[j.status] ?? j.status}{j.reason ? ` · ${j.reason}` : ""} <span className="muted">{timeLabel(j.at)}</span></li>)}</ul>
        </details>
      )}
      {detail.aiEvents.length > 0 && (
        <details style={{ marginTop: ".4rem" }}><summary className="small">Riwayat status AI</summary>
          <ul className="small" style={{ margin: ".3rem 0 0 1rem", padding: 0 }}>{detail.aiEvents.map((e) => <li key={e.version}>v{e.version}: {e.from} → {e.to}{e.reason ? ` (${e.reason})` : ""} · {e.actor ?? "sistem"} · <span className="muted">{timeLabel(e.at)}</span></li>)}</ul>
        </details>
      )}

      </section>

      <section className="info-sec">
      <h3>Tim &amp; PIC chat</h3>
      <p className="small" style={{ margin: ".2rem 0" }}>Tim: <strong>{c.teamName ?? "Belum ada"}</strong> · PIC chat: <strong>{c.assigneeName ?? "Belum ditugaskan"}</strong> {c.strayLead && <Badge kind="warn">Lead nyasar</Badge>} {c.escalated && <Badge kind="bad">Eskalasi</Badge>}</p>
      {detail.can.assign && (
        <>
          <label htmlFor="as-team">Tim</label>
          <select id="as-team" value={teamId} onChange={(e) => { setTeamId(e.target.value); setAssigneeId(""); }}><option value="">— tanpa tim —</option>{detail.routing.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
          <label htmlFor="as-pic">PIC chat (opsional)</label>
          <select id="as-pic" value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)}><option value="">— belum ditugaskan —</option>{members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
          <button type="button" style={{ marginTop: ".5rem", width: "100%" }} disabled={busy} onClick={() => void run("POST", `/api/v1/conversations/${c.id}/assign`, { teamId: teamId || null, assigneeId: assigneeId || null, expectedVersion: c.assignVersion })}>Simpan penugasan</button>
          <p className="small muted" style={{ margin: ".3rem 0 0" }}>Jika pengguna lain mengubahnya lebih dulu, Anda akan diminta memuat ulang (tidak ada penimpaan diam-diam).</p>
        </>
      )}
      {detail.can.transfer && (
        <details style={{ marginTop: ".6rem" }}><summary className="small"><strong>Alihkan ke tim lain</strong> (percakapan yang sama)</summary>
          <label htmlFor="tr-team">Tim tujuan</label>
          <select id="tr-team" value={toTeam} onChange={(e) => setToTeam(e.target.value)}><option value="">— pilih tim —</option>{detail.routing.allTeams.filter((t) => t.id !== c.teamId).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
          <label className="check"><input type="checkbox" checked={stray} onChange={(e) => setStray(e.target.checked)} /> Tandai sebagai lead nyasar</label>
          <label htmlFor="tr-note">Catatan (opsional)</label>
          <input id="tr-note" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
          <button type="button" style={{ marginTop: ".5rem" }} disabled={busy || !toTeam} onClick={() => void run("POST", `/api/v1/conversations/${c.id}/transfer`, { teamId: toTeam, strayLead: stray, note: note || undefined, expectedVersion: c.assignVersion }).then(() => { setToTeam(""); setNote(""); })}>Alihkan</button>
          <p className="small muted" style={{ margin: ".3rem 0 0" }}>Anggota tim tujuan hanya mendapat akses ke <strong>percakapan ini</strong>, bukan seluruh channel. Pelanggan tetap di nomor yang sama.</p>
        </details>
      )}
      {detail.can.assign && !detail.can.transfer && null}
      {detail.can.assign && (
        <button type="button" className="link small" style={{ marginTop: ".5rem" }} disabled={busy} onClick={() => void run("POST", `/api/v1/conversations/${c.id}/stray-lead`, { value: !c.strayLead })}>{c.strayLead ? "Hapus penanda Lead nyasar" : "Tandai Lead nyasar"}</button>
      )}
      {err && <Notice kind="error">{err}</Notice>}
      </section>

      <section className="info-sec">
      <h3>Kontak</h3>
      <p className="small" style={{ margin: ".2rem 0" }}><strong>{detail.contact.displayName ?? "Tanpa nama"}</strong> <span className="muted mono">{detail.contact.publicRef}</span></p>
      {detail.contact.identities.map((i) => <div key={`${i.type}:${i.value}`} className="small mono">{i.type}: {i.value}</div>)}
      {detail.leadSources.length > 0 && <div className="small" style={{ marginTop: ".3rem" }}><strong>Sumber lead</strong>{detail.leadSources.map((l, k) => <div key={k}>{l.sourceType ?? "—"}{l.headline ? ` · ${l.headline}` : ""}{l.sourceUrl ? <> · <a href={l.sourceUrl} target="_blank" rel="noopener noreferrer">tautan</a></> : null}</div>)}</div>}

      </section>
      {detail.labelsEnabled && <section className="info-sec"><ChatLabelsPanel conversationId={c.id} canView={!!detail.can.labelView} canApply={!!detail.can.label} onChanged={onChanged} /></section>}
      {detail.labelsEnabled && <section className="info-sec"><ChatPipelinePanel conversationId={c.id} canCreate={!!detail.can.pipeline} /></section>}
      <section className="info-sec" aria-label="Follow-up otomatis"><FollowUpPanel key={c.id} conversationId={c.id} enabled={!!detail.followUpEnabled} canControl={!!detail.can.followup} refreshKey={`${c.changeAt}|${c.teamId ?? ""}|${c.aiVersion}|${c.lastMessageAt ?? ""}`} /></section>
      {detail.otherChannels.length > 0 && (
        <section className="info-sec">
          <h3>Riwayat di channel lain</h3>
          <p className="small muted" style={{ margin: ".1rem 0" }}>Hanya channel yang Anda berizin.</p>
          <ul className="small" style={{ margin: 0, paddingLeft: "1rem" }}>{detail.otherChannels.map((o) => <li key={o.id}><button type="button" className="link" onClick={() => onOpen(o.id)}>{o.channelName}</button> · {o.preview?.text ?? "—"} <span className="muted">{timeLabel(o.lastMessageAt)}</span></li>)}</ul>
        </section>
      )}
      {detail.activity.length > 0 && (
        <section className="info-sec">
          <h3>Aktivitas penting</h3>
          <ul className="small" style={{ margin: 0, paddingLeft: "1rem" }}>{detail.activity.map((a, k) => <li key={k}>{a.action.replace("conversation.", "")} · {a.actor ?? "sistem"} <span className="muted">{timeLabel(a.at)}</span></li>)}</ul>
        </section>
      )}
    </aside>
  );
}
