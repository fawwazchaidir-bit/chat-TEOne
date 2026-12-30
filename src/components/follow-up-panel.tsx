"use client";
/**
 * Panel follow-up otomatis pada detail percakapan inbox (Tahap 6 PR B2; ADR-0048), mengikuti pola `TemplateSender`. SEMUA keputusan ada di SERVER: flag `follow_up` dan izin `followup.control` dihitung
 * server (detail percakapan + respons status) dan hanya dicerminkan di sini; menyembunyikan tombol bukan penjaga (server menolak ulang tiap aksi: flag mati ⇒ 404 FEATURE_DISABLED sebelum izin,
 * lalu 403/404 menurut akses percakapan). Teks status (label, ringkasan, alasan, jam WIB) dipakai APA ADANYA dari server: klien tidak menghitung zona waktu maupun alasan sendiri.
 * Flag mati ⇒ hanya kartu "Belum tersedia" dan TIDAK ada permintaan jaringan (komponen yang memuat data tidak dirender). Tanpa polling sendiri: status dimuat saat percakapan dibuka/berganti, saat `refreshKey` berubah (inbox menurunkannya dari
 * detail percakapan: tim, versi AI, pesan terakhir, penanda perubahan ⇒ alih tim/ambil alih AI/pesan baru memuat ulang panel; U-03) dan lewat "Muat ulang". Perubahan yang tidak menyentuh baris percakapan (mis. runner melewati langkah) baru terlihat
 * pada muat ulang berikutnya, karena itu panel menampilkan "Dimuat pukul …" (jam perangkat dalam zona organisasi dari respons; hanya penanda kesegaran, bukan data bisnis).
 * Privasi: panel hanya menampilkan status/jadwal; tidak ada isi pesan pelanggan maupun teks follow-up. Tanpa innerHTML: semua teks dirender sebagai teks React.
 *
 * PR R2 / P115-3 (temuan pemeriksaan PR #115 §4; ADR-0051): panel menulis keterangan KILL SWITCH (global, channel, fitur `follow_up`, chat) di atas jadwal, dan lencana "Siap" tidak pernah tampil sendirian. Keadaannya dibaca SERVER saat status dimuat
 * (`killStatus`: `tidak_menyala` | `menyala` | `tidak_terbaca`; tanpa alasan bebas dan id mentah) dan dipakai apa adanya. "Tidak dapat diperiksa" = pembacaan gagal: ditampilkan NETRAL (kuning, tanpa kata "menyala"), bukan sebagai kill switch yang menyala.
 * Tetap tanpa polling: keterangan hanya sesegar pemuatan terakhir ("Dimuat pukul …"); spanduk merah inbox (polling) menampilkan kill switch global/fitur/channel, tingkat chat hanya terlihat di panel ini.
 * RB-2 (peninjauan putaran 2): bila muat ulang GAGAL padahal `view` lama masih ada, keterangan kill switch dan lencana "Siap" TIDAK boleh menyatakan keadaan lama sebagai pasti (`killShown`): keduanya menjadi "tidak dapat diperiksa" yang netral sampai muat ulang berhasil.
 */
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Badge, NotAvailable } from "./ui";
import { Notice, describeError, useApi } from "./client";
import type { ConversationFollowUpView, FollowUpKillStatusView, FollowUpScheduleStatus, FollowUpScheduleView, FollowUpStepStatus } from "@/modules/follow-up/view-types";

type BadgeKind = "ok" | "warn" | "bad" | "na" | undefined;
/** Hasil jeda dan opt-out (`PauseResult`/`OptOutResult`) memakai dua bidang yang sama untuk tampilan. */
type ActResp = { changed: boolean; canceled: number };
type Flash = { kind: "ok" | "info" | "error"; text: string };
type Confirm = "optout" | "cabut" | null;
type Act = "pause" | "resume" | "optout" | "cabut";

/** Teks pendek status langkah/jadwal (kata Indonesia sehari-hari; status disampaikan juga lewat TEKS, bukan warna saja). Kalimat lengkap dan alasan datang dari server (`label`/`summary`). */
const STEP_STATUS: Record<FollowUpStepStatus, [string, BadgeKind]> = {
  terjadwal: ["Terjadwal", undefined], diproses: ["Sedang diproses", "warn"], dikirim: ["Dikirim", undefined], selesai: ["Selesai", "ok"],
  dilewati: ["Dilewati", "na"], batal: ["Dibatalkan", "na"], gagal: ["Gagal", "bad"], belum_pasti: ["BELUM PASTI", "warn"],
};
const SCHEDULE_STATUS: Record<FollowUpScheduleStatus, [string, BadgeKind]> = { aktif: ["Menunggu jadwal", undefined], selesai: ["Selesai", "ok"], batal: ["Dibatalkan", "na"] };
/** Status yang tidak dikenal (server lebih baru dari klien) tampil apa adanya, bukan menjadi galat render. */
const pick = <K extends string>(m: Record<K, [string, BadgeKind]>, k: K): [string, BadgeKind] => m[k] ?? [k, "na"];

/** "HH.MM" untuk saat `d` dalam zona `tz` (zona organisasi dari respons server); null bila zona tidak dikenal (Intl melempar) — penanda dihilangkan, bukan ditebak. */
function clockLabel(d: Date, tz: string): string | null {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d);
    const hh = parts.find((x) => x.type === "hour")?.value; const mm = parts.find((x) => x.type === "minute")?.value;
    return hh && mm ? `${hh}.${mm}` : null;
  } catch { return null; }
}

export function FollowUpPanel({ conversationId, enabled, canControl, refreshKey }: { conversationId: string; enabled: boolean; canControl: boolean; refreshKey?: string }) {
  if (!enabled) return <Off />;
  return <ActivePanel conversationId={conversationId} canControl={canControl} refreshKey={refreshKey} />;
}

function Off() {
  return (
    <>
      <h3>Follow-up otomatis <NotAvailable stage={6} /></h3>
      <p className="small muted" style={{ margin: ".1rem 0" }}>Fitur ini belum menyala di lingkungan ini (feature flag <code className="mono">follow_up</code> mati), jadi jadwal, jeda, dan opt-out follow-up belum dapat dilihat atau diubah di sini.</p>
    </>
  );
}

function ScheduleBlock({ s }: { s: FollowUpScheduleView }) {
  const [label, kind] = pick(SCHEDULE_STATUS, s.status);
  return (
    <div>
      <p style={{ margin: ".3rem 0 .1rem" }}><Badge kind={kind}>{label}</Badge> <span className="small">{s.summary}</span></p>
      <ul className="small" style={{ margin: ".2rem 0 0 1rem", padding: 0 }}>
        {s.steps.map((st) => {
          const [sl, sk] = pick(STEP_STATUS, st.status);
          return <li key={st.step}><Badge kind={sk}>{sl}</Badge> {st.label}</li>;
        })}
      </ul>
      <p className="small muted" style={{ margin: ".2rem 0 0" }}>Pesan pelanggan pemicu: {s.triggerAtLabel}. Jadwal dibuat {s.createdAtLabel}.</p>
    </div>
  );
}

/**
 * Keterangan kill switch yang BOLEH dipakai tampilan (RB-2). Muat ulang gagal (`loadErr` terisi: jaringan, 5xx, atau jawaban ditolak) padahal `view` lama masih ada ⇒ keadaan kill switch pada pemuatan lama TIDAK dinyatakan pasti,
 * ke arah mana pun (bukan "tidak ada yang menyala", bukan "menyala"): diperlakukan sebagai tidak dapat diperiksa. `loadErr` baru kosong lagi saat muat ulang BERHASIL (bersama penggantian `view`). Kalimatnya dibuat di klien karena
 * kegagalannya terjadi di klien (tidak ada jawaban server yang dapat dipakai); sengaja tanpa kata "menyala".
 */
function killShown(k: FollowUpKillStatusView, loadErr: string | null): FollowUpKillStatusView {
  return loadErr
    ? { state: "tidak_terbaca", levels: [], levelLabels: [], label: "Kill switch: tidak dapat diperiksa karena status gagal dimuat ulang. Keterangan kill switch pada pemuatan sebelumnya tidak dapat dipastikan masih berlaku, jadi panel belum dapat memastikan apakah follow-up chat ini sedang dihentikan." }
    : k;
}

/**
 * Keterangan kill switch (P115-3): kalimat dan daftar tingkat datang dari server. Menyala ⇒ peringatan merah (role="alert") dengan tingkatnya; tidak dapat diperiksa ⇒ kuning NETRAL dengan "Coba lagi" (bukan merah dan tanpa kata "menyala":
 * keadaannya tidak diketahui); tidak menyala ⇒ satu baris abu-abu yang menyatakan bahwa pemeriksaan dilakukan.
 */
function KillBlock({ k, onRetry }: { k: FollowUpKillStatusView; onRetry?: () => void }) {
  if (k.state === "menyala") {
    return (
      <div role="group" aria-label="Status kill switch follow-up chat ini">
        <Notice kind="error">{k.label}<ul>{k.levelLabels.map((t) => <li key={t}>{t}</li>)}</ul></Notice>
      </div>
    );
  }
  if (k.state === "tidak_terbaca") {
    return (
      <div role="group" aria-label="Status kill switch follow-up chat ini">
        <Notice kind="warn">{k.label}{" "}{onRetry && <button type="button" className="link small" onClick={onRetry}>Coba lagi</button>}</Notice>
      </div>
    );
  }
  return <p className="small muted" style={{ margin: ".2rem 0" }}>{k.label}</p>;
}

/** "Siap" tidak pernah tampil tanpa keterangan kill switch (P115-3): hanya bila pembacaan bersih; selain itu lencananya sendiri yang menyebutkannya (keadaan tak dikenal diperlakukan sebagai tidak dapat diperiksa). */
function ReadyBadge({ k }: { k: FollowUpKillStatusView }) {
  if (k.state === "tidak_menyala") return <Badge kind="ok">Siap</Badge>;
  if (k.state === "menyala") return <Badge kind="warn">Siap, tetapi ditahan kill switch</Badge>;
  return <Badge kind="na">Siap, kill switch tidak dapat diperiksa</Badge>;
}

function ActivePanel({ conversationId, canControl, refreshKey }: { conversationId: string; canControl: boolean; refreshKey?: string }) {
  const api = useApi();
  const [view, setView] = useState<ConversationFollowUpView | null>(null);
  const [loadedAt, setLoadedAt] = useState<Date | null>(null); // U-03: kapan status terakhir dimuat (jam perangkat; hanya penanda kesegaran)
  const [loading, setLoading] = useState(true);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [off, setOff] = useState(false); // server menjawab 404 FEATURE_DISABLED
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState<Flash | null>(null);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const busyRef = useRef(false);
  const alive = useRef(true);
  const loadSeq = useRef(0);
  // U-06: tombol pemicu digantikan tombol konfirmasi (dan sebaliknya), jadi fokus dipindahkan secara eksplisit: konfirmasi muncul ⇒ tombol "Ya …"; Batal/selesai ⇒ kembali ke tombol pemicu.
  const noteId = useId();
  const yesRef = useRef<HTMLButtonElement>(null);
  const pauseRef = useRef<HTMLButtonElement>(null);
  const optRef = useRef<HTMLButtonElement>(null);
  const focusAfter = useRef<"pause" | "opt" | null>(null);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    setLoading(true);
    const r = await api<ConversationFollowUpView>("GET", `/api/v1/conversations/${conversationId}/follow-up`);
    if (!alive.current || seq !== loadSeq.current) return; // jawaban usang diabaikan
    setLoading(false);
    if (r.ok) {
      const d = r.data;
      // P115-3: jawaban tanpa `killStatus` (mis. klien baru + server lama) DITOLAK, supaya "Siap" tidak pernah tampil tanpa keterangan kill switch.
      if (d && typeof d === "object" && d.controls && Array.isArray(d.history) && d.killStatus && typeof d.killStatus.state === "string") { setView(d); setLoadedAt(new Date()); setLoadErr(null); setOff(false); }
      else setLoadErr("Status follow-up tidak terbaca dari server. Coba muat ulang.");
    } else if (r.status === 404 && r.error.code === "FEATURE_DISABLED") setOff(true);
    else setLoadErr(r.status === 0 ? "Koneksi terputus. Status follow-up belum dimuat." : describeError(r.error));
  }, [api, conversationId]);
  // `refreshKey` berubah (alih tim, versi AI, pesan baru pada detail percakapan) ⇒ muat ulang; `loadSeq` membuang jawaban usang (U-03).
  useEffect(() => { void load(); }, [load, refreshKey]);
  useEffect(() => { if (confirm) yesRef.current?.focus(); }, [confirm]); // konfirmasi muncul ⇒ fokus ke tombol konfirmasi pertama
  useEffect(() => { // Batal/aksi selesai ⇒ fokus kembali ke tombol pemicu (dicoba setelah `busy` selesai: tombol yang dinonaktifkan tidak dapat difokuskan)
    if (focusAfter.current && confirm === null && !busy) { const t = focusAfter.current; focusAfter.current = null; (t === "pause" ? pauseRef : optRef).current?.focus(); }
  });

  const act = async (kind: Act) => {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true); setFlash(null); setConfirm(null);
    focusAfter.current = kind === "pause" || kind === "resume" ? "pause" : "opt";
    const r = kind === "pause" || kind === "resume"
      ? await api<ActResp>("PUT", `/api/v1/conversations/${conversationId}/follow-up/pause`, { paused: kind === "pause" })
      : await api<ActResp>("PUT", `/api/v1/conversations/${conversationId}/follow-up/opt-out`, { optedOut: kind === "optout" });
    busyRef.current = false;
    if (!alive.current) return;
    setBusy(false);
    if (r.ok) {
      const changed = r.data?.changed === true;
      const n = typeof r.data?.canceled === "number" ? r.data.canceled : 0;
      const canceled = n > 0 ? ` ${n} jadwal yang menunggu dibatalkan.` : "";
      if (kind === "pause") setFlash({ kind: changed ? "ok" : "info", text: changed ? `Jeda dicatat untuk chat ini.${canceled}` : `Chat ini sudah dalam keadaan dijeda.${canceled}` });
      else if (kind === "resume") setFlash({ kind: changed ? "ok" : "info", text: changed ? "Jeda dicabut. Jadwal yang sudah dibatalkan tidak dihidupkan kembali; jadwal baru hanya dibuat sesudah balasan AI berikutnya." : "Chat ini tidak sedang dijeda." });
      else if (kind === "optout") setFlash({ kind: changed ? "ok" : "info", text: changed ? `Opt-out dicatat. Follow-up chat ini tidak dijadwalkan sampai opt-out dicabut.${canceled}` : `Chat ini sudah ditandai opt-out.${canceled}` });
      else setFlash({ kind: changed ? "ok" : "info", text: changed ? "Opt-out dicabut. Jadwal lama tidak dihidupkan kembali; jadwal baru hanya dibuat sesudah balasan AI berikutnya." : "Chat ini tidak sedang ditandai opt-out." });
    } else if (r.status === 404 && r.error.code === "FEATURE_DISABLED") { setOff(true); return; }
    else setFlash({ kind: "error", text: r.status === 0 ? "Koneksi terputus. Hasil aksi tidak diketahui — periksa status sebelum mengulang." : describeError(r.error) });
    void load();
  };

  const cancelConfirm = () => { focusAfter.current = "opt"; setConfirm(null); };

  if (off) return <Off />;
  // Tombol hanya tampil bila server MENYATAKAN boleh pada percakapan ini dua kali (detail percakapan dan respons status); server tetap memeriksa saat aksi.
  const canAct = canControl && !!view?.can.control;
  const loadedLabel = view && loadedAt ? clockLabel(loadedAt, view.timezone) : null; // U-03: penanda kesegaran (jam perangkat dalam zona organisasi dari respons)
  return (
    <>
      <h3>Follow-up otomatis <Badge kind="warn">Belum terbukti nyata</Badge></h3>
      {loading && !view && <p className="small muted" role="status">Memuat status follow-up…</p>}
      {loadErr && <Notice kind="error">{loadErr} <button type="button" className="link small" onClick={() => void load()}>Coba lagi</button></Notice>}
      {view && (
        <>
          <KillBlock k={killShown(view.killStatus, loadErr)} onRetry={loadErr ? undefined : () => void load()} />
          <div role="group" aria-label="Penanda follow-up chat ini" style={{ margin: ".2rem 0" }}>
            {view.controls.optedOut && <Badge kind="bad">Opt-out</Badge>}{" "}
            {view.controls.paused && <Badge kind="warn">Dijeda</Badge>}
            {!view.controls.optedOut && !view.controls.paused && <span className="small muted">Tidak dijeda dan tidak opt-out.</span>}
          </div>
          {view.controls.optedOut && (
            <p className="small" style={{ margin: ".1rem 0" }}>
              Ditandai oleh {view.controls.optOutSource === "pelanggan" ? "pelanggan (frasa terdeteksi)" : view.controls.optOutSource === "admin" ? "admin (manual)" : "—"}{view.controls.optedOutAtLabel ? ` · ${view.controls.optedOutAtLabel}` : ""}. Follow-up tidak dijadwalkan sampai opt-out dicabut.
            </p>
          )}
          {view.controls.paused && <p className="small" style={{ margin: ".1rem 0" }}>Dijeda{view.controls.pausedAtLabel ? ` sejak ${view.controls.pausedAtLabel}` : ""}. Jadwal baru tidak dibuat selama dijeda.</p>}

          <div role="group" aria-label="Jadwal follow-up">
            {view.current ? <ScheduleBlock s={view.current} /> : <p className="small muted" style={{ margin: ".3rem 0" }}>Belum ada jadwal follow-up untuk chat ini. Jadwal hanya dibuat sesudah balasan AI atas pesan pelanggan (D-63) dan hanya bila tim pemegang chat siap.</p>}
          </div>

          <p className="small" style={{ margin: ".4rem 0 .1rem" }}>
            {view.team ? (
              <>
                Tim pemegang: <strong>{view.team.name}</strong>{" "}
                {view.team.enabled ? <Badge kind="ok">Follow-up tim diaktifkan</Badge> : <Badge kind="na">Follow-up tim belum diaktifkan</Badge>}{" "}
                {view.team.ready ? <ReadyBadge k={killShown(view.killStatus, loadErr)} /> : <Badge kind="warn">Belum siap</Badge>}
                {view.team.problem && <span className="muted"> — {view.team.problem}</span>}
              </>
            ) : <>Chat ini belum punya tim sehingga tidak mendapat follow-up (D-60).</>}
          </p>

          {canAct ? (
            <div className="row" style={{ marginTop: ".4rem" }} role="group" aria-label="Kendali follow-up chat ini">
              {confirm === "optout" ? (
                <>
                  <button type="button" ref={yesRef} aria-describedby={noteId} disabled={busy} onClick={() => void act("optout")}>Ya, tandai opt-out</button>
                  <button type="button" className="secondary" onClick={() => cancelConfirm()}>Batal</button>
                </>
              ) : confirm === "cabut" ? (
                <>
                  <button type="button" ref={yesRef} aria-describedby={noteId} disabled={busy} onClick={() => void act("cabut")}>Ya, cabut opt-out</button>
                  <button type="button" className="secondary" onClick={() => cancelConfirm()}>Batal</button>
                </>
              ) : (
                <>
                  <button type="button" ref={pauseRef} className="secondary" disabled={busy} onClick={() => void act(view.controls.paused ? "resume" : "pause")}>{view.controls.paused ? "Lanjutkan follow-up" : "Jeda follow-up chat ini"}</button>
                  <button type="button" ref={optRef} className="secondary" disabled={busy} onClick={() => setConfirm(view.controls.optedOut ? "cabut" : "optout")}>{view.controls.optedOut ? "Cabut opt-out" : "Tandai berhenti (opt-out)"}</button>
                </>
              )}
            </div>
          ) : <p className="small muted" style={{ margin: ".4rem 0 0" }}>Anda tidak berizin menjeda atau menandai opt-out pada percakapan ini (izin <code className="mono">followup.control</code>).</p>}
          {confirm === "optout" && <p id={noteId} className="small muted" style={{ margin: ".3rem 0 0" }}>Menandai opt-out membatalkan jadwal yang menunggu dan mencegah jadwal baru sampai opt-out dicabut. AI tidak dimatikan dan pelanggan tidak dikirimi pesan konfirmasi.</p>}
          {confirm === "cabut" && <p id={noteId} className="small muted" style={{ margin: ".3rem 0 0" }}>Mencabut opt-out hanya mengizinkan jadwal BARU (sesudah balasan AI berikutnya). Jadwal yang sudah dibatalkan tidak dihidupkan kembali.</p>}

          {view.history.length > 0 ? (
            <details style={{ marginTop: ".4rem" }}>
              <summary className="small">Riwayat jadwal sebelumnya ({view.history.length})</summary>
              <ul className="small" style={{ margin: ".3rem 0 0 1rem", padding: 0 }}>{view.history.map((h) => <li key={h.id}>{h.summary} <span className="muted">· dibuat {h.createdAtLabel}</span></li>)}</ul>
            </details>
          ) : <p className="small muted" style={{ margin: ".3rem 0 0" }}>Belum ada riwayat jadwal sebelumnya.</p>}
          <details style={{ marginTop: ".4rem" }}>
            <summary className="small">Arti opt-out dan jeda</summary>
            <p className="small muted" style={{ margin: ".3rem 0 0" }}>
              Opt-out hanya menghentikan follow-up otomatis untuk chat ini (D-61): AI tidak dimatikan dan pelanggan tidak dikirimi pesan konfirmasi. Jeda menghentikan follow-up chat ini sementara sampai dilanjutkan. Keduanya membatalkan jadwal yang menunggu,
              dan jadwal yang sudah dibatalkan tidak dihidupkan kembali. Pelanggan yang menekan tombol &quot;Berhenti&quot; pada template tetap dicatat opt-out, tetapi percakapannya juga diteruskan ke admin (D-67, D-51).
              Kill switch yang menghentikan follow-up: global, channel chat ini, fitur follow-up, atau chat ini. Kill switch fitur Balasan AI TIDAK menghentikan follow-up (D-65).
            </p>
          </details>
          <p className="small muted" style={{ margin: ".3rem 0 0" }}>Waktu ditampilkan dalam zona {view.timezone}.{loadedLabel ? ` Dimuat pukul ${loadedLabel}.` : ""} <button type="button" className="link small" disabled={loading} onClick={() => void load()}>{loading ? "Memuat…" : "Muat ulang"}</button></p>
        </>
      )}
      <div aria-live="polite">{flash && <Notice kind={flash.kind}>{flash.text}</Notice>}</div>
    </>
  );
}
