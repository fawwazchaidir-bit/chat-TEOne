"use client";
/**
 * Halaman pengaturan follow-up otomatis (Tahap 6 PR B2; ADR-0048): (1) pengaturan umum (jam kirim D-59, waktu FU-1 D-58, daftar kata opt-out D-61/D-66), (2) nilai tetap dan ASUMSI,
 * (3) tim dan teks FU-1/FU-2 (D-60). Komponen ini hanya DIRENDER oleh halaman `/follow-up` setelah SERVER memeriksa flag `follow_up` dan izin `followup.manage`; di sini tidak ada keputusan flag/izin
 * (server menolak ulang tiap permintaan: flag mati ⇒ 404 FEATURE_DISABLED sebelum izin). Angka, batas, dan nilai bawaan datang dari server (`limits`, `defaults`, `fixed`); klien hanya memberi umpan balik
 * dini (format HH.MM, rentang) dan server tetap penentu. `PATCH` hanya mengirim field yang BERUBAH. Tidak ada teks contoh bawaan: teks FU diisi pemilik (D-60). Teks dirender sebagai teks React (tanpa innerHTML).
 *
 * PR P115-1/P115-2 (temuan pemeriksaan PR #115, `docs/gates/audit-pr115-2026-12-28.md` §4): (P115-1) form menyimpan `version` (token konkurensi opak dari server) dan mengirimnya sebagai `expectedVersion`; bila pengelola lain sudah menyimpan sejak halaman
 * dibuka, server menolak dengan 409 `FOLLOW_UP_SETTINGS_STALE` dan UI meminta "Muat ulang pengaturan" (draf lokal dibuang dengan peringatan eksplisit; form dibangun ulang dari nilai server lewat `key`), supaya daftar frasa pengelola lain tidak tertimpa diam-diam.
 * (P115-2) menghapus frasa BAWAAN (D-61/D-66) meminta konfirmasi inline; frasa bawaan yang hilang dari draf dapat dipulihkan satu klik (ke POSISINYA di daftar tersimpan, bukan ke akhir daftar: U-R3), dan daftar tersimpan yang sudah tidak memuat
 * frasa bawaan diberi catatan tetap. Frasa non-bawaan dihapus tanpa konfirmasi. Teks konfirmasi, catatan tetap, dan butir D-67 menyebut jujur bahwa daftar yang SAMA dipakai untuk teks tombol balasan cepat/interaktif template dan untuk
 * pemindaian pesan lama saat jadwal baru dibuat (U-R1; hooks.ts `isOptOutCandidate`, schedule.ts, ADR-0047 §3b), jadi menghapus frasa juga berakibat pada tombol bertuliskan frasa itu.
 *
 * PR R2 (temuan pemeriksaan PR #115 §4; ADR-0051): (P115-4) `liveTextNote` = kalimat "teks FU-n yang Anda simpan LANGSUNG berlaku untuk langkah yang belum dikirim" tepat di atas tombol "Simpan sebagai versi baru", HANYA pada tim yang follow-up-nya sudah
 * diaktifkan dan tim aktif (kondisi efektif runner, bukan "Siap"); (P115-3) satu kalimat statis di bagian "Tim dan teks" bahwa "Siap" = pengaturan tim lengkap, bukan jaminan terkirim (kill switch menghentikannya; keadaan per percakapan tampil di panel inbox).
 */
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Badge, NotAvailable } from "./ui";
import { Notice, describeError, useApi, type ApiError } from "./client";
import type { FollowUpSettingsView, FollowUpTeamView, FollowUpTextVersionView } from "@/modules/follow-up/view-types";

type Settings = FollowUpSettingsView["settings"];
type Patch = Partial<Pick<Settings, "sendStartMinute" | "sendEndMinute" | "fu1OffsetMinutes" | "optOutPhrases">>;
type Step = 1 | 2;
type Flash = { kind: "ok" | "info"; text: string };
type ActResp = { changed: boolean };

// ── Konversi dan validasi MURNI untuk umpan balik dini; server memvalidasi ulang dan menjadi penentu ──
const pad = (n: number) => String(n).padStart(2, "0");
/** Menit sejak 00.00 → "HH.MM" (1440 → "24.00"). */
const toHM = (min: number) => `${pad(Math.floor(min / 60))}.${pad(min % 60)}`;
/** "08.00" atau "8:00" → menit; null bila bukan jam sah (jam 0–24, menit 0–59; jam 24 hanya "24.00"). */
const parseHM = (s: string): number | null => {
  const m = /^(\d{1,2})[.:](\d{2})$/.exec(s.trim());
  if (!m) return null;
  const h = Number(m[1]); const mi = Number(m[2]);
  if (mi > 59 || h > 24 || (h === 24 && mi !== 0)) return null;
  return h * 60 + mi;
};
const fmtDuration = (min: number) => { const h = Math.floor(min / 60); const m = min % 60; return h && m ? `${h} jam ${m} menit` : h ? `${h} jam` : `${m} menit`; };
/** Normalisasi kecil (huruf kecil, spasi tunggal). Server menormalkan lebih lanjut (tanda baca) dan tetap penentu. */
const normPhrase = (p: string) => p.toLowerCase().replace(/\s+/g, " ").trim();
/**
 * U-R3 (putaran 2 P115-2): menyisipkan kembali frasa bawaan yang hilang dari draf pada POSISINYA, bukan di akhir daftar. Posisi dirujuk ke daftar TERSIMPAN (`saved`) bila frasa itu ada di sana, sehingga
 * "hapus (dikonfirmasi) lalu pulihkan SEBELUM menyimpan" menghasilkan draf IDENTIK (isi dan URUTAN) dengan yang tersimpan: `dirty` tidak palsu, tombol Simpan tetap nonaktif, dan tidak ada tulis ulang urutan,
 * audit, atau kenaikan token versi (urutan frasa ikut menentukan token). Frasa yang tidak ada di daftar tersimpan (dihapus dan disimpan lebih dulu) dirujuk ke urutan bawaan `defaults`.
 * Cara: tiap frasa disisipkan tepat sesudah pendahulunya yang terdekat di rujukan dan masih ada di draf (tanpa pendahulu ⇒ paling depan); yang ada di daftar tersimpan diproses menurut urutan tersimpan,
 * sisanya menurut urutan bawaan. Frasa tambahan (non-bawaan) tidak diubah dan tidak dipindahkan. Murni (diuji sebagai fungsi di tests/unit/tahap6-followup-ui-statis-units.test.ts).
 */
function restoreMissingDefaults(draft: readonly string[], missing: readonly string[], saved: readonly string[], defaults: readonly string[]): string[] {
  const inSaved = missing.filter((p) => saved.includes(p)).sort((a, b) => saved.indexOf(a) - saved.indexOf(b));
  const others = missing.filter((p) => !saved.includes(p)).sort((a, b) => defaults.indexOf(a) - defaults.indexOf(b));
  const out = [...draft];
  for (const p of [...inSaved, ...others]) {
    if (out.includes(p)) continue;
    const ref = saved.includes(p) ? saved : defaults;
    const at = ref.indexOf(p);
    let idx = at < 0 ? out.length : 0; // tidak ada di rujukan (seharusnya tidak terjadi) ⇒ akhir; tanpa pendahulu yang masih ada di draf ⇒ paling depan
    for (let j = at - 1; j >= 0; j--) { const k = out.indexOf(ref[j]!); if (k >= 0) { idx = k + 1; break; } }
    out.splice(idx, 0, p);
  }
  return out;
}
/**
 * P115-4 (temuan pemeriksaan PR #115, audit §4): kalimat "teks baru LANGSUNG berlaku", tampil di atas tombol "Simpan sebagai versi baru" HANYA bila follow-up tim itu sudah diaktifkan DAN tim aktif: kondisi efektif yang dipakai runner
 * (`isTeamFollowUpReady(...).enabled` = tim ada, aktif, dan diaktifkan; runner.ts, schedule.ts), BUKAN `ready`, supaya tim yang diaktifkan tetapi "Belum siap" tetap mendapat peringatan, dan tim nonaktif (yang `enabled`-nya masih true) tidak.
 * Isi dibatasi pada yang dibuktikan kode: teks versi terbaru dibaca runner di titik komit tiap langkah (runner.ts evaluate; texts.ts getActiveTexts; tidak ada salinan di jadwal), jadi langkah tim itu yang BELUM dikirim memakainya, juga yang sudah
 * dijadwalkan; langkah yang sudah mulai dikirim dan pesan yang sudah terkirim tidak berubah. Tanpa kata "aktif" (tes statis; AGENTS §4) dan tanpa janji waktu. Murni (diuji PERILAKUNYA dari sumber komponen ini).
 */
function liveTextNote(step: Step, team: Pick<FollowUpTeamView, "active" | "enabled">): string | null {
  if (!team.active || !team.enabled) return null;
  return `Follow-up tim ini sudah diaktifkan: teks FU-${step} yang Anda simpan LANGSUNG berlaku untuk langkah FU-${step} tim ini yang belum dikirim, termasuk yang sudah dijadwalkan sebelumnya. Pastikan teksnya sudah final sebelum disimpan.`;
}
/** Pesan galat server: pesan utama + daftar masalah bila ada (`details.problems`). Tanpa kode teknis. */
function serverMessage(e: ApiError): { text: string; problems: string[] } {
  const d = e.details as { problems?: unknown } | null | undefined;
  const problems = d && Array.isArray(d.problems) ? d.problems.filter((x): x is string => typeof x === "string") : [];
  return { text: problems.length ? "Pengaturan tidak disimpan. Perbaiki hal berikut:" : describeError(e), problems };
}

export function FollowUpSettings() {
  const api = useApi();
  const [data, setData] = useState<FollowUpSettingsView | null>(null);
  const [teams, setTeams] = useState<FollowUpTeamView[] | null>(null);
  const [dataErr, setDataErr] = useState<string | null>(null);
  const [teamsErr, setTeamsErr] = useState<string | null>(null);
  const [off, setOff] = useState(false); // server menjawab 404 FEATURE_DISABLED
  // P115-1: setiap GET pengaturan yang berhasil MEMBANGUN ULANG form (key naik) dari nilai server. Form tidak pernah memegang draf yang berasal dari versi lain daripada `data.settings.version`;
  // jadi `expectedVersion` yang dikirim selalu pasangan dari draf yang sedang diedit (tidak ada draf basi yang "disahkan" oleh versi baru).
  const [formKey, setFormKey] = useState(0);
  const [reloadNote, setReloadNote] = useState<string | null>(null); // null = pemuatan pertama; string = form dibangun ulang sesudah muat ulang ⇒ catatan bahwa draf lama dibuang + RINGKASAN isinya (boleh kosong), supaya ketikan tidak hilang tanpa jejak
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const loadSettings = useCallback(async (isReload = false, lost = ""): Promise<boolean> => {
    const r = await api<FollowUpSettingsView>("GET", "/api/v1/follow-up/settings");
    if (!alive.current) return false;
    if (r.ok) {
      if (r.data && r.data.settings && typeof r.data.settings.version === "string" && r.data.limits && r.data.defaults && r.data.fixed) { setData(r.data); setDataErr(null); setReloadNote(isReload ? lost : null); setFormKey((k) => k + 1); return true; }
      setDataErr("Pengaturan tidak terbaca dari server. Coba muat ulang halaman.");
    } else if (r.status === 404 && r.error.code === "FEATURE_DISABLED") setOff(true);
    else setDataErr(r.status === 0 ? "Koneksi terputus. Pengaturan belum dimuat." : describeError(r.error));
    return false;
  }, [api]);
  const loadTeams = useCallback(async () => {
    const r = await api<{ items: FollowUpTeamView[] }>("GET", "/api/v1/follow-up/teams");
    if (!alive.current) return;
    if (r.ok) { setTeams(Array.isArray(r.data?.items) ? r.data.items : []); setTeamsErr(null); }
    else if (r.status === 404 && r.error.code === "FEATURE_DISABLED") setOff(true);
    else setTeamsErr(r.status === 0 ? "Koneksi terputus. Daftar tim belum dimuat." : describeError(r.error));
  }, [api]);
  useEffect(() => { void loadSettings(); void loadTeams(); }, [loadSettings, loadTeams]);

  if (off) return <div className="card"><p><NotAvailable stage={6} /> Fitur follow-up otomatis belum menyala di lingkungan ini (server menjawab 404).</p></div>;
  return (
    <>
      <section className="card" aria-labelledby="fu-general-h">
        <h2 id="fu-general-h">Pengaturan umum</h2>
        {dataErr && <Notice kind="error">{dataErr} <button type="button" className="link small" onClick={() => void loadSettings(data !== null)}>Coba lagi</button></Notice>}
        {!data && !dataErr && <p className="small muted" role="status">Memuat pengaturan…</p>}
        {data && <SettingsForm key={formKey} view={data} reloaded={reloadNote} onReload={(lost) => loadSettings(true, lost)} onSaved={(s) => setData((d) => (d ? { ...d, settings: s } : d))} />}
      </section>

      {data && (
        <section className="card" aria-labelledby="fu-fixed-h">
          <h2 id="fu-fixed-h">Nilai tetap dan ASUMSI</h2>
          <p className="small muted">Nilai berikut adalah konstanta di kode, bukan pengaturan. Yang bertanda ASUMSI belum diputuskan pemilik.</p>
          <ul className="small" style={{ margin: ".3rem 0 .6rem 1.1rem", padding: 0 }}>
            <li>Margin keterlambatan worker: jadwal tidak pernah lebih lambat dari <strong>{data.fixed.marginMinutes.value} menit</strong> sebelum jam kirim berakhir. {data.fixed.marginMinutes.assumption && <Badge kind="warn">ASUMSI</Badge>}</li>
            <li>Toleransi keterlambatan: langkah yang diproses lebih dari <strong>{data.fixed.lateToleranceMinutes.value} menit</strong> sesudah jatuh tempo dilewati, bukan dikirim terlambat. {data.fixed.lateToleranceMinutes.assumption && <Badge kind="warn">ASUMSI</Badge>}</li>
          </ul>
          <h3>Keputusan yang berlaku</h3>
          <ul className="small" style={{ margin: ".3rem 0 0 1.1rem", padding: 0 }}>
            <li><strong>D-63</strong>: pada rilis pertama follow-up hanya dijadwalkan sesudah balasan AI, bukan sesudah balasan admin.</li>
            <li><strong>D-64</strong>: FU-1 yang jatuh di luar jam kirim ditunda ke jam buka berikutnya (tidak dimajukan dan tidak langsung dibatalkan).</li>
            <li><strong>D-65</strong>: mematikan balasan AI (flag <code className="mono">ai_answers</code> atau kill switch <code className="mono">ai_reply</code>) TIDAK membatalkan follow-up yang sudah terjadwal. Untuk menghentikan follow-up secara menyeluruh, pakai kill switch <code className="mono">follow_up</code> atau global. Pelanggan yang membalas follow-up saat balasan AI mati harus dijawab admin.</li>
            <li><strong>D-67</strong>: pelanggan yang menekan tombol &quot;Berhenti&quot; pada template dicatat opt-out selama teks tombolnya ada di daftar frasa opt-out di bawah (daftar yang sama dipakai untuk pesan yang diketik dan untuk teks tombol balasan cepat atau interaktif), tetapi percakapannya tetap diteruskan ke admin (D-51); itu pengecualian dari D-61. Bila frasa itu dihapus dari daftar, tombol bertuliskan frasa itu tidak lagi dicatat opt-out secara otomatis.</li>
          </ul>
        </section>
      )}

      <section aria-labelledby="fu-teams-h">
        <h2 id="fu-teams-h">Tim dan teks</h2>
        <p className="small muted">Follow-up diaktifkan per tim (D-60). Teks FU-1 dan FU-2 diisi pemilik per tim; selama belum lengkap dan sah, follow-up tim itu tidak dapat diaktifkan. Teks berversi: menyimpan = membuat versi baru, versi lama tetap tersimpan.</p>
        <p className="small muted">&quot;Siap&quot; berarti pengaturan tim ini lengkap (diaktifkan, dan kedua teks sah). Itu bukan jaminan follow-up sedang terkirim: kill switch global, fitur follow-up, channel, atau chat menghentikannya walau tim Siap. Keadaan kill switch untuk satu percakapan tampil di panel percakapan inbox; spanduk merah di inbox menampilkan kill switch global, fitur, dan channel.</p>
        {teamsErr && <Notice kind="error">{teamsErr} <button type="button" className="link small" onClick={() => void loadTeams()}>Coba lagi</button></Notice>}
        {!teams && !teamsErr && <p className="small muted" role="status">Memuat daftar tim…</p>}
        {teams && teams.length === 0 && <p className="small muted">Belum ada tim.</p>}
        {teams?.map((t) => <TeamCard key={t.teamId} team={t} onChanged={loadTeams} />)}
        {teams && <p><button type="button" className="secondary" onClick={() => void loadTeams()}>Muat ulang daftar tim</button></p>}
      </section>
    </>
  );
}

/** Catatan sesudah form dibangun ulang dari nilai server (P115-1): jujur bahwa draf lokal sebelumnya dibuang. */
const RELOADED_TEXT = "Pengaturan dimuat ulang dari server. Perubahan yang belum disimpan di form sebelumnya sudah DIBUANG; nilai di bawah adalah nilai terbaru yang berlaku. Ulangi perubahan Anda bila masih diperlukan.";

function SettingsForm({ view, reloaded, onReload, onSaved }: { view: FollowUpSettingsView; reloaded: string | null; onReload: (lost: string) => Promise<boolean>; onSaved: (s: Settings) => void }) {
  const api = useApi();
  const { settings: cur, defaults, limits, fixed } = view;
  const [startText, setStartText] = useState(toHM(cur.sendStartMinute));
  const [endText, setEndText] = useState(toHM(cur.sendEndMinute));
  const [fu1Text, setFu1Text] = useState(String(cur.fu1OffsetMinutes));
  const [phrases, setPhrases] = useState<string[]>([...cur.optOutPhrases]);
  const [newPhrase, setNewPhrase] = useState("");
  const [phraseMsg, setPhraseMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState<Flash | null>(reloaded !== null ? { kind: "info", text: RELOADED_TEXT + (reloaded ? ` Perubahan Anda yang belum tersimpan sebelumnya (untuk diulang bila perlu): ${reloaded}.` : "") } : null);
  const [srv, setSrv] = useState<{ text: string; problems: string[] } | null>(null);
  const [stale, setStale] = useState(false); // P115-1: server menolak simpan (409 FOLLOW_UP_SETTINGS_STALE) karena pengaturan sudah berubah sejak halaman dibuka
  const [reloading, setReloading] = useState(false);
  const [pendingRemove, setPendingRemove] = useState<string | null>(null); // P115-2: frasa BAWAAN yang menunggu konfirmasi hapus (paling banyak satu)
  const busyRef = useRef(false);
  const reloadingRef = useRef(false);
  const newPhraseRef = useRef<HTMLInputElement>(null); // U-06: tombol "Hapus" ikut hilang bersama itemnya, jadi fokus dipindah ke kolom "Tambah frasa" (tidak jatuh ke body)
  // P115-2: fokus konfirmasi hapus frasa bawaan. Konfirmasi muncul ⇒ tombol "Ya, hapus frasa bawaan" difokuskan; Batal ⇒ kembali ke tombol "Hapus" frasa itu (yang tetap ada).
  const yesRemoveRef = useRef<HTMLButtonElement>(null);
  const removeBtnRefs = useRef(new Map<string, HTMLButtonElement>());
  const refocusPhrase = useRef<string | null>(null);
  useEffect(() => {
    if (pendingRemove !== null) yesRemoveRef.current?.focus();
    else if (refocusPhrase.current !== null) { removeBtnRefs.current.get(refocusPhrase.current)?.focus(); refocusPhrase.current = null; }
  }, [pendingRemove]);
  // Form dibangun ulang sesudah "Muat ulang pengaturan": tombol pemicu sudah hilang bersama form lama, jadi fokus dipindah ke kolom "Tambah frasa" (pola U-06) agar tidak jatuh ke body.
  useEffect(() => { if (reloaded !== null) newPhraseRef.current?.focus(); }, [reloaded]);

  const startMin = parseHM(startText);
  const endMin = parseHM(endText);
  let hoursProblem: string | null = null;
  if (startMin === null || endMin === null) hoursProblem = "Format jam harus HH.MM, mis. 08.00.";
  else if (startMin < limits.startMin || startMin > limits.startMax) hoursProblem = `Jam mulai harus antara ${toHM(limits.startMin)} dan ${toHM(limits.startMax)}.`;
  else if (endMin < limits.endMin || endMin > limits.endMax) hoursProblem = `Jam berakhir harus antara ${toHM(limits.endMin)} dan ${toHM(limits.endMax)}.`;
  else if (startMin >= endMin) hoursProblem = "Jam mulai harus lebih awal dari jam berakhir.";
  else if (endMin - fixed.marginMinutes.value <= startMin) hoursProblem = `Rentang jam kirim terlalu pendek: harus lebih dari ${fixed.marginMinutes.value} menit.`;
  const fu1 = /^\d{1,5}$/.test(fu1Text.trim()) ? Number(fu1Text.trim()) : null;
  const fu1Problem = fu1 === null || fu1 < limits.fu1Min || fu1 > limits.fu1Max ? `Waktu FU-1 harus bilangan bulat ${limits.fu1Min}–${limits.fu1Max} menit.` : null;
  const phrasesProblem = phrases.length < limits.phrasesMin || phrases.length > limits.phrasesMax ? `Daftar harus berisi ${limits.phrasesMin}–${limits.phrasesMax} frasa.` : null;

  // Hanya field yang BERUBAH yang dikirim (server menggabungkan dengan nilai berlaku).
  const patch: Patch = {};
  if (!hoursProblem && startMin !== null && endMin !== null) {
    if (startMin !== cur.sendStartMinute) patch.sendStartMinute = startMin;
    if (endMin !== cur.sendEndMinute) patch.sendEndMinute = endMin;
  }
  if (!fu1Problem && fu1 !== null && fu1 !== cur.fu1OffsetMinutes) patch.fu1OffsetMinutes = fu1;
  if (!phrasesProblem && phrases.join("\u0000") !== cur.optOutPhrases.join("\u0000")) patch.optOutPhrases = phrases;
  const valid = !hoursProblem && !fu1Problem && !phrasesProblem;
  const dirty = Object.keys(patch).length > 0;
  const defaultSet = new Set(defaults.optOutPhrases);
  // P115-1: ringkasan isian yang BELUM tersimpan (dari isian di layar, termasuk yang belum sah), dipakai di peringatan "sudah diubah" dan dibawa ke catatan sesudah muat ulang agar ketikan tidak hilang tanpa jejak.
  const pending: string[] = [];
  if (startText.trim() !== toHM(cur.sendStartMinute)) pending.push(`jam mulai kirim ${startText.trim() || "(kosong)"}`);
  if (endText.trim() !== toHM(cur.sendEndMinute)) pending.push(`jam berakhir kirim ${endText.trim() || "(kosong)"}`);
  if (fu1Text.trim() !== String(cur.fu1OffsetMinutes)) pending.push(`waktu FU-1 ${fu1Text.trim() || "(kosong)"} menit`);
  const addedPhrases = phrases.filter((x) => !cur.optOutPhrases.includes(x));
  const removedPhrases = cur.optOutPhrases.filter((x) => !phrases.includes(x));
  if (addedPhrases.length > 0) pending.push(`tambah frasa ${addedPhrases.map((x) => `"${x}"`).join(", ")}`);
  if (removedPhrases.length > 0) pending.push(`hapus frasa ${removedPhrases.map((x) => `"${x}"`).join(", ")}`);
  // P115-2: frasa bawaan yang ada di daftar TERSIMPAN tetapi tidak di draf = yang akan dihapus saat simpan. Semuanya sudah dikonfirmasi lewat "Ya, hapus frasa bawaan" (penghapusan frasa bawaan tidak mungkin
  // terjadi tanpa konfirmasi), jadi seluruhnya dikirim sebagai `acknowledgeRemovedDefaults`. Server tetap penentu: ia menghitung sendiri frasa bawaan yang hilang dan menolak (409) bila ada yang tidak diakui.
  const removedSaved = cur.optOutPhrases.filter((p) => defaultSet.has(p) && !phrases.includes(p));
  // Frasa bawaan yang tidak ada di draf (termasuk yang sudah dihapus dan disimpan sebelumnya): dapat dipulihkan satu klik, dan keadaannya diberi catatan tetap.
  const missingDefaults = defaults.optOutPhrases.filter((p) => !phrases.includes(p));
  const removeFrom = (p: string) => { setPhrases(phrases.filter((x) => x !== p)); setFlash(null); newPhraseRef.current?.focus(); };
  const restoreDefaults = () => {
    if (phrases.length + missingDefaults.length > limits.phrasesMax) { setPhraseMsg(`Daftar akan melebihi ${limits.phrasesMax} frasa (batas). Hapus beberapa frasa tambahan dahulu.`); return; }
    // U-R3: tiap frasa kembali ke POSISINYA (daftar tersimpan lebih dulu, lalu urutan bawaan), bukan ke akhir: hapus lalu pulihkan sebelum menyimpan = draf identik dengan yang tersimpan (tanpa `dirty` palsu).
    setPhrases(restoreMissingDefaults(phrases, missingDefaults, cur.optOutPhrases, defaults.optOutPhrases)); setPendingRemove(null); setPhraseMsg(null); setFlash(null);
    newPhraseRef.current?.focus(); // tombol "Pulihkan" hilang bersamaan dengan catatannya (pola U-06)
  };

  const addPhrase = () => {
    const p = normPhrase(newPhrase);
    if (!p) return;
    const len = [...p].length;
    if (len < limits.phraseLenMin || len > limits.phraseLenMax) { setPhraseMsg(`Frasa harus ${limits.phraseLenMin}–${limits.phraseLenMax} karakter.`); return; }
    if (phrases.includes(p)) { setPhraseMsg("Frasa itu sudah ada di daftar."); return; }
    if (phrases.length >= limits.phrasesMax) { setPhraseMsg(`Daftar sudah berisi ${limits.phrasesMax} frasa (batas).`); return; }
    setPhrases([...phrases, p]); setNewPhrase(""); setPhraseMsg(null);
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (busyRef.current || !valid || !dirty) return;
    busyRef.current = true; setBusy(true); setFlash(null); setSrv(null); setStale(false); setPendingRemove(null);
    // P115-1: `expectedVersion` = versi yang dimuat bersama draf ini; server menolak (409) bila pengaturan sudah berubah. P115-2: `acknowledgeRemovedDefaults` hanya bila ada frasa bawaan yang dihapus (sudah dikonfirmasi).
    const body = { ...patch, expectedVersion: cur.version, ...(patch.optOutPhrases && removedSaved.length > 0 ? { acknowledgeRemovedDefaults: removedSaved } : {}) };
    const r = await api<Settings>("PATCH", "/api/v1/follow-up/settings", body);
    busyRef.current = false; setBusy(false);
    if (r.ok && r.data && Array.isArray(r.data.optOutPhrases) && typeof r.data.version === "string") {
      const s = r.data;
      onSaved(s);
      setStartText(toHM(s.sendStartMinute)); setEndText(toHM(s.sendEndMinute)); setFu1Text(String(s.fu1OffsetMinutes)); setPhrases([...s.optOutPhrases]);
      setFlash({ kind: "ok", text: "Pengaturan disimpan. Waktu FU-1 dan perhitungan margin jam kirim berlaku untuk jadwal BARU. Jam kirim diperiksa ulang tepat sebelum kirim, jadi perubahan jam kirim juga memengaruhi langkah yang sudah terjadwal." });
    } else if (r.ok) setSrv({ text: "Jawaban server tidak terbaca. Muat ulang halaman untuk memeriksa nilai yang berlaku.", problems: [] });
    else if (r.status === 409 && r.error.code === "FOLLOW_UP_SETTINGS_STALE") setStale(true);
    else setSrv(r.status === 0 ? { text: "Koneksi terputus. Pengaturan mungkin belum tersimpan — muat ulang halaman untuk memeriksa.", problems: [] } : serverMessage(r.error));
  };
  const reload = async () => {
    if (reloadingRef.current) return;
    reloadingRef.current = true; setReloading(true);
    const ok = await onReload(pending.join("; "));
    reloadingRef.current = false;
    if (!ok) setReloading(false); // berhasil ⇒ induk membangun ulang form (komponen ini dipasang ulang); gagal ⇒ peringatan tetap tampil dan tombol dapat dicoba lagi
  };

  return (
    <form onSubmit={save} aria-label="Form pengaturan umum follow-up" noValidate>
      <p className="small muted">Zona waktu: <strong>{cur.timezone}</strong> (mengikuti Pengaturan Organisasi; tidak diubah di sini). Waktu FU-1 dan perhitungan margin jam kirim berlaku untuk jadwal BARU (jadwal yang sudah dibuat tidak dihitung ulang). Jam kirim diperiksa ulang tepat sebelum kirim, jadi perubahan jam kirim juga memengaruhi langkah yang sudah terjadwal.</p>

      <fieldset style={{ border: 0, padding: 0, margin: ".5rem 0" }}>
        <legend><strong>Jam kirim</strong> (D-59)</legend>
        <div className="row">
          <div>
            <label htmlFor="fu-start">Jam mulai kirim (HH.MM)</label>
            <input id="fu-start" inputMode="numeric" autoComplete="off" value={startText} aria-invalid={hoursProblem !== null} aria-describedby="fu-hours-help" onChange={(e) => { setStartText(e.target.value); setFlash(null); }} />
          </div>
          <div>
            <label htmlFor="fu-end">Jam berakhir kirim (HH.MM)</label>
            <input id="fu-end" inputMode="numeric" autoComplete="off" value={endText} aria-invalid={hoursProblem !== null} aria-describedby="fu-hours-help" onChange={(e) => { setEndText(e.target.value); setFlash(null); }} />
          </div>
          <div className="auto"><button type="button" className="secondary" onClick={() => { setStartText(toHM(defaults.sendStartMinute)); setEndText(toHM(defaults.sendEndMinute)); setFlash(null); }}>Kembalikan jam kirim ke bawaan ({toHM(defaults.sendStartMinute)}–{toHM(defaults.sendEndMinute)})</button></div>
        </div>
        <p id="fu-hours-help" className="small muted" style={{ margin: ".2rem 0" }}>Format 24 jam, mis. 08.00 dan 21.30. Batas: mulai {toHM(limits.startMin)}–{toHM(limits.startMax)}, berakhir {toHM(limits.endMin)}–{toHM(limits.endMax)}.</p>
        {hoursProblem && <p className="small" role="alert" style={{ color: "var(--bad)", margin: ".2rem 0" }}>{hoursProblem}</p>}
      </fieldset>

      <fieldset style={{ border: 0, padding: 0, margin: ".5rem 0" }}>
        <legend><strong>Waktu FU-1</strong> (D-58)</legend>
        <div className="row">
          <div>
            <label htmlFor="fu-fu1">Waktu FU-1 (menit setelah pesan pelanggan)</label>
            <input id="fu-fu1" inputMode="numeric" autoComplete="off" value={fu1Text} aria-invalid={fu1Problem !== null} aria-describedby="fu-fu1-help" onChange={(e) => { setFu1Text(e.target.value); setFlash(null); }} />
          </div>
          <div className="auto"><button type="button" className="secondary" onClick={() => { setFu1Text(String(defaults.fu1OffsetMinutes)); setFlash(null); }}>Kembalikan waktu FU-1 ke bawaan ({defaults.fu1OffsetMinutes} menit)</button></div>
        </div>
        <p id="fu-fu1-help" className="small muted" style={{ margin: ".2rem 0" }}>{fu1 !== null && !fu1Problem ? `${fu1} menit = ${fmtDuration(fu1)} sesudah pesan pelanggan yang sudah dibalas AI. ` : ""}Batas: {limits.fu1Min}–{limits.fu1Max} menit. FU-1 tetap tunduk pada jam kirim dan jendela layanan 24 jam.</p>
        {fu1Problem && <p className="small" role="alert" style={{ color: "var(--bad)", margin: ".2rem 0" }}>{fu1Problem}</p>}
      </fieldset>

      <fieldset style={{ border: 0, padding: 0, margin: ".5rem 0" }}>
        <legend><strong>Kata opt-out</strong> (D-61, D-66)</legend>
        <p className="small muted" style={{ margin: ".2rem 0" }}>Pesan pelanggan dianggap permintaan berhenti hanya bila SELURUH pesan sama dengan satu frasa di daftar ini; pesan itu boleh diapit paling banyak 3 kata pengisi sopan (mis. tolong, ya, kak). Huruf besar/kecil, tanda baca, dan aksen tidak dibedakan. Variasi ejaan (mis. &quot;setop&quot;), kalimat panjang, dan bahasa lain TIDAK terdeteksi: pelanggan itu tetap dapat menerima follow-up sampai admin memakai &quot;Tandai berhenti (opt-out)&quot; manual dari inbox. Server menormalkan frasa dan tetap penentu.</p>
        <ul aria-label="Frasa opt-out" style={{ listStyle: "none", margin: ".3rem 0", padding: 0, display: "flex", flexWrap: "wrap", gap: ".35rem" }}>
          {phrases.map((p) => (
            <li key={p} className="chip" style={{ display: "inline-flex", alignItems: "center", gap: ".35rem" }}>
              <span>{p}</span>{defaultSet.has(p) && <Badge kind="na">bawaan</Badge>}
              <button type="button" className="link small" aria-label={`Hapus frasa ${p}`} ref={(el) => { if (el) removeBtnRefs.current.set(p, el); else removeBtnRefs.current.delete(p); }} onClick={() => { if (defaultSet.has(p)) setPendingRemove(p); else removeFrom(p); }}>Hapus</button>
            </li>
          ))}
        </ul>
        {phrasesProblem && <p className="small" role="alert" style={{ color: "var(--bad)", margin: ".2rem 0" }}>{phrasesProblem}</p>}
        {/* P115-2: konfirmasi INLINE hanya untuk frasa BAWAAN (D-61/D-66); frasa tambahan dihapus langsung. Satu konfirmasi pada satu waktu; aria-live agar pembaca layar mengumumkannya. */}
        <div aria-live="polite">
          {pendingRemove !== null && phrases.includes(pendingRemove) && (
            <div role="group" aria-label="Konfirmasi hapus frasa bawaan">
              <Notice kind="warn"><span id="fu-del-default-note">Frasa &quot;{pendingRemove}&quot; termasuk permintaan berhenti yang wajib dikenali secara bawaan (D-61, D-66). Bila dihapus dan disimpan, pelanggan yang menulisnya TIDAK lagi tercatat berhenti secara otomatis dan tetap dapat menerima follow-up (FU-1 dan FU-2, juga sesudah balasan AI berikutnya) sampai admin menandai opt-out manual dari inbox (&quot;Tandai berhenti (opt-out)&quot;). Akibat yang sama berlaku bagi pelanggan yang menekan tombol balasan cepat atau tombol interaktif pada template yang bertuliskan frasa itu (D-67): daftar ini juga dipakai untuk teks tombol dan untuk memindai pesan lama saat jadwal baru dibuat, jadi tombol itu tidak lagi dicatat opt-out secara otomatis. Penghapusan baru berlaku setelah Anda menekan &quot;Simpan pengaturan&quot;.</span></Notice>
              <div className="row">
                <button type="button" ref={yesRemoveRef} aria-describedby="fu-del-default-note" onClick={() => { const p = pendingRemove; setPendingRemove(null); removeFrom(p); }}>Ya, hapus frasa bawaan</button>
                <button type="button" className="secondary" onClick={() => { refocusPhrase.current = pendingRemove; setPendingRemove(null); }}>Batal</button>
              </div>
            </div>
          )}
        </div>
        {missingDefaults.length > 0 && <p className="small" id="fu-missing-defaults" style={{ margin: ".2rem 0" }}>Frasa bawaan yang TIDAK ada di daftar ini: {missingDefaults.join(", ")}. Pelanggan yang menulis frasa itu tidak tercatat berhenti secara otomatis dan tetap dapat menerima follow-up. Hal yang sama berlaku bagi pelanggan yang menekan tombol balasan cepat atau tombol interaktif pada template yang bertuliskan frasa itu (D-67): tombol itu tidak dicatat opt-out secara otomatis.</p>}
        <div className="row">
          <div>
            <label htmlFor="fu-phrase-new">Tambah frasa opt-out</label>
            <input id="fu-phrase-new" ref={newPhraseRef} autoComplete="off" value={newPhrase} aria-describedby="fu-phrase-help" onChange={(e) => { setNewPhrase(e.target.value); setPhraseMsg(null); }} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addPhrase(); } }} />
          </div>
          <div className="auto"><button type="button" className="secondary" onClick={addPhrase}>Tambah frasa</button></div>
          <div className="auto"><button type="button" className="secondary" onClick={() => { setPhrases([...defaults.optOutPhrases]); setPendingRemove(null); setPhraseMsg(null); setFlash(null); }}>Kembalikan daftar frasa ke bawaan</button></div>
          {missingDefaults.length > 0 && <div className="auto"><button type="button" className="secondary" onClick={restoreDefaults}>Pulihkan frasa bawaan ({missingDefaults.length})</button></div>}
        </div>
        <p id="fu-phrase-help" className="small muted" style={{ margin: ".2rem 0" }}>{limits.phrasesMin}–{limits.phrasesMax} frasa, tiap frasa {limits.phraseLenMin}–{limits.phraseLenMax} karakter (huruf, angka, spasi). Frasa yang ditambahkan tidak berlaku sebelum disimpan.</p>
        {phraseMsg && <p className="small" role="alert" style={{ color: "var(--bad)", margin: ".2rem 0" }}>{phraseMsg}</p>}
      </fieldset>

      <div aria-live="polite">
        {flash && <Notice kind={flash.kind}>{flash.text}</Notice>}
        {stale && (
          <Notice kind="error">
            Pengaturan sudah diubah pengguna lain sejak halaman ini dibuka, jadi perubahan Anda TIDAK disimpan. Gunakan tombol di bawah untuk memuat ulang pengaturan dan melihat nilai terbaru: perubahan yang belum tersimpan di form ini akan DIBUANG dan perlu Anda ulangi.
            {pending.length > 0 && <span> Perubahan Anda yang belum tersimpan: {pending.join("; ")}.</span>}
            <p style={{ margin: ".4rem 0 0" }}><button type="button" className="secondary" disabled={reloading} onClick={() => void reload()}>{reloading ? "Memuat ulang…" : "Muat ulang pengaturan"}</button></p>
          </Notice>
        )}
        {srv && <Notice kind="error">{srv.text}{srv.problems.length > 0 && <ul>{srv.problems.map((p, i) => <li key={i}>{p}</li>)}</ul>}</Notice>}
      </div>
      <button type="submit" disabled={busy || !valid || !dirty}>{busy ? "Menyimpan…" : "Simpan pengaturan"}</button>
      {!dirty && valid && <span className="small muted"> Tidak ada perubahan.</span>}
    </form>
  );
}

function TeamCard({ team, onChanged }: { team: FollowUpTeamView; onChanged: () => Promise<void> }) {
  const api = useApi();
  const hid = `fu-team-${team.teamId}-h`;
  const [draft, setDraft] = useState<Record<Step, string>>({ 1: team.texts[1]?.body ?? "", 2: team.texts[2]?.body ?? "" });
  const [errs, setErrs] = useState<Record<Step, string | null>>({ 1: null, 2: null });
  const [hist, setHist] = useState<Record<Step, FollowUpTextVersionView[] | null>>({ 1: null, 2: null });
  const [histErr, setHistErr] = useState<Record<Step, string | null>>({ 1: null, 2: null });
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState<Flash | null>(null);
  const [actErr, setActErr] = useState<string | null>(null);
  const [confirmOff, setConfirmOff] = useState(false);
  const busyRef = useRef(false);
  const histOpen = useRef<Record<Step, boolean>>({ 1: false, 2: false }); // U-04: <details> tidak terkontrol; keadaan terbuka dicatat agar riwayat yang sedang dibuka dimuat ulang sesudah simpan
  // U-06: fokus konfirmasi nonaktifkan tim. Tombol pemicu digantikan konfirmasi (dan sebaliknya), jadi fokus dipindahkan secara eksplisit.
  const yesOffRef = useRef<HTMLButtonElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const refocusToggle = useRef(false);
  useEffect(() => { if (confirmOff) yesOffRef.current?.focus(); }, [confirmOff]); // konfirmasi muncul ⇒ tombol pertamanya difokuskan
  useEffect(() => { if (refocusToggle.current && !busy && !confirmOff) { refocusToggle.current = false; toggleRef.current?.focus(); } }); // selesai/Batal ⇒ kembali ke tombol aktivasi/nonaktifkan (dicoba lagi sesudah daftar tim dimuat ulang)

  const setStepErr = (step: Step, v: string | null) => setErrs((e) => ({ ...e, [step]: v }));
  const saveText = async (step: Step) => {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true); setStepErr(step, null); setFlash(null); setActErr(null);
    const r = await api<{ versionNo: number; body: string }>("POST", `/api/v1/follow-up/teams/${team.teamId}/texts`, { step, body: draft[step] });
    busyRef.current = false; setBusy(false);
    if (r.ok) {
      if (typeof r.data?.body === "string") setDraft((d) => ({ ...d, [step]: r.data.body }));
      setFlash({ kind: "ok", text: `Teks FU-${step} tersimpan sebagai versi ${r.data?.versionNo ?? "baru"}.` });
      // U-04: riwayat yang sedang terbuka dimuat ulang (daftar lama tetap tampil sampai yang baru tiba; tidak ada "Memuat riwayat…" yang macet); yang tertutup dikosongkan agar pembukaan berikutnya memuat ulang.
      if (histOpen.current[step]) void loadHist(step); else setHist((h) => ({ ...h, [step]: null }));
      await onChanged();
    } else setStepErr(step, r.status === 0 ? "Koneksi terputus. Teks mungkin belum tersimpan — muat ulang daftar tim untuk memeriksa." : r.error.message);
  };
  const loadHist = async (step: Step) => {
    setHistErr((e) => ({ ...e, [step]: null }));
    const r = await api<{ items: FollowUpTextVersionView[] }>("GET", `/api/v1/follow-up/teams/${team.teamId}/texts?step=${step}`);
    if (r.ok) setHist((h) => ({ ...h, [step]: Array.isArray(r.data?.items) ? r.data.items : [] }));
    else setHistErr((e) => ({ ...e, [step]: r.status === 0 ? "Koneksi terputus. Riwayat belum dimuat." : describeError(r.error) }));
  };
  const setEnabled = async (enabled: boolean) => {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true); setFlash(null); setActErr(null); setConfirmOff(false); refocusToggle.current = true;
    const r = await api<ActResp & { canceledSchedules?: number }>("PUT", `/api/v1/follow-up/teams/${team.teamId}/enabled`, { enabled });
    if (r.ok) {
      const n = typeof r.data?.canceledSchedules === "number" ? r.data.canceledSchedules : 0;
      setFlash({ kind: "ok", text: enabled ? "Follow-up tim diaktifkan. Hanya berlaku untuk jadwal baru sesudah balasan AI berikutnya; chat lama tidak dijadwalkan ulang." : `Follow-up tim dinonaktifkan. ${n} jadwal yang menunggu dibatalkan.` });
      await onChanged();
    } else setActErr(r.status === 0 ? "Koneksi terputus. Perubahan mungkin belum tersimpan — muat ulang daftar tim untuk memeriksa." : describeError(r.error));
    busyRef.current = false; setBusy(false); // U-06: tombol tetap terkunci sampai daftar tim dimuat ulang, supaya fokus dikembalikan ke tombol yang sudah final
  };

  const textsOk = team.textProblems[1] === null && team.textProblems[2] === null;
  const canActivate = team.active && textsOk;
  const whyNot = !team.active ? "Tim nonaktif." : (team.textProblems[1] ?? team.textProblems[2]);
  const stepBlock = (step: Step) => {
    const active = team.texts[step];
    const tid = `fu-t-${team.teamId}-${step}`;
    const draftText = draft[step];
    const dirty = draftText.trim() !== "" && draftText.trim() !== (active?.body ?? "").trim();
    const err = errs[step];
    const liveNote = liveTextNote(step, team); // P115-4: kalimat hanya bila tim sudah diaktifkan dan aktif
    const versions = hist[step];
    return (
      <div key={step} role="group" aria-label={`Langkah FU-${step}`} style={{ marginTop: ".7rem" }}>
        <h4 style={{ margin: ".2rem 0" }}>FU-{step}{active ? <span className="small muted"> · versi berlaku v{active.versionNo}</span> : null}</h4>
        {active ? (
          <>
            <div className="small" style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", background: "var(--surface-2)", border: "1px solid var(--line)", borderRadius: 10, padding: ".5rem .7rem" }}>{active.body}</div>
            {team.textProblems[step] && <p className="small" style={{ color: "var(--bad)", margin: ".2rem 0" }}>{team.textProblems[step]}</p>}
          </>
        ) : <p className="small muted" style={{ margin: ".2rem 0" }}>Teks belum diisi — follow-up tim ini tidak dapat diaktifkan.</p>}
        <label htmlFor={tid}>Teks FU-{step}</label>
        <textarea id={tid} rows={3} value={draftText} aria-invalid={err !== null} aria-describedby={`${tid}-n${err ? ` ${tid}-e` : ""}`} onChange={(e) => { setDraft((d) => ({ ...d, [step]: e.target.value })); setStepErr(step, null); setFlash(null); }} />
        <div id={`${tid}-n`} className="small muted">{[...draftText].length} karakter · tanpa harga, tanggal jadwal, tautan, atau janji waktu (D-15); server yang menilai isinya.</div>
        {err && <div id={`${tid}-e`} className="small" role="alert" style={{ color: "var(--bad)", margin: ".2rem 0" }}>{err}</div>}
        {liveNote && <div id={`${tid}-live`} className="notice info" role="note">{liveNote}</div>}
        <p style={{ margin: ".4rem 0" }}><button type="button" disabled={busy || !dirty || !team.active} aria-describedby={liveNote ? `${tid}-live` : undefined} onClick={() => void saveText(step)}>Simpan sebagai versi baru</button></p>
        <details onToggle={(e) => { const open = (e.currentTarget as HTMLDetailsElement).open; histOpen.current[step] = open; if (open) void loadHist(step); }}>
          <summary className="small">Riwayat versi FU-{step}</summary>
          {histErr[step] && <Notice kind="error">{histErr[step]}</Notice>}
          {versions === null && !histErr[step] && <p className="small muted" role="status">Memuat riwayat…</p>}
          {versions !== null && versions.length === 0 && <p className="small muted">Belum ada versi tersimpan.</p>}
          {versions !== null && versions.length > 0 && (
            <ul className="small" style={{ margin: ".3rem 0 0 1rem", padding: 0 }}>
              {versions.map((v) => (
                <li key={v.id}>
                  <strong>v{v.versionNo}</strong> · {v.createdAtLabel}{v.createdByName ? ` · ${v.createdByName}` : ""}
                  <div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{v.body}</div>
                </li>
              ))}
            </ul>
          )}
        </details>
      </div>
    );
  };

  return (
    <article className="card" aria-labelledby={hid}>
      <h3 id={hid} style={{ marginTop: 0 }}>{team.name}</h3>
      <p style={{ margin: ".2rem 0" }}>
        {!team.active && <><Badge kind="na">Tim nonaktif</Badge>{" "}</>}
        {team.enabled ? <Badge kind="ok">Follow-up diaktifkan</Badge> : <Badge kind="na">Follow-up belum diaktifkan</Badge>}{" "}
        {team.ready ? <Badge kind="ok">Siap</Badge> : <Badge kind="warn">Belum siap</Badge>}
      </p>
      {team.problem && <p className="small muted" style={{ margin: ".2rem 0" }}>Belum siap: {team.problem}</p>}
      {stepBlock(1)}
      {stepBlock(2)}
      <div style={{ marginTop: ".8rem" }}>
        {team.enabled ? (
          confirmOff ? (
            <>
              <Notice kind="warn">Menonaktifkan follow-up tim ini membatalkan semua jadwal follow-up yang menunggu untuk tim ini. Jadwal yang sudah dibatalkan tidak dihidupkan kembali.</Notice>
              <div className="row">
                <button type="button" ref={yesOffRef} disabled={busy} onClick={() => void setEnabled(false)}>Ya, nonaktifkan</button>
                <button type="button" className="secondary" onClick={() => { refocusToggle.current = true; setConfirmOff(false); }}>Batal</button>
              </div>
            </>
          ) : <button type="button" ref={toggleRef} className="secondary" disabled={busy} onClick={() => setConfirmOff(true)}>Nonaktifkan follow-up tim</button>
        ) : (
          <>
            <button type="button" ref={toggleRef} disabled={busy || !canActivate} aria-describedby={!canActivate ? `${hid}-why` : undefined} onClick={() => void setEnabled(true)}>Aktifkan follow-up tim</button>
            {!canActivate && whyNot && <p id={`${hid}-why`} className="small muted" style={{ margin: ".3rem 0 0" }}>Belum dapat diaktifkan: {whyNot}</p>}
          </>
        )}
      </div>
      <div aria-live="polite">
        {flash && <Notice kind={flash.kind}>{flash.text}</Notice>}
        {actErr && <Notice kind="error">{actErr}</Notice>}
      </div>
    </article>
  );
}
