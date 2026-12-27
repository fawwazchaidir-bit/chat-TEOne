/**
 * Worker follow-up FU-1/FU-2 (Tahap 6 PR B1; ADR-0046 §6; prompt Tahap 6 §7 dan §9; kontrak inti #3, #5, #6, #7; AGENTS §3, §6, §7, §9).
 * Memakai pola titik komit `ai-reply.ts` (ADR-0038/0040/0041) tetapi pada tabel sendiri (`follow_up_schedules`/`follow_up_steps`): follow-up TIDAK memakai `automation_jobs` dan `jobs.ts` tidak diubah.
 *
 * ALUR satu langkah:
 *  1. `sweepFollowUps(now)`: flag `follow_up` mati ⇒ batalkan SEMUA jadwal aktif (`flag_dimatikan`); kill switch (global/channel/fitur/chat, menyala SEKARANG atau pernah menyala sesudah jadwal dibuat) ⇒
 *     batal `kill_switch:<cakupan>`; pulihkan sewa kedaluwarsa; selaraskan langkah `dikirim` dengan status pesan; tutup jadwal tanpa langkah aktif.
 *  2. Pilih langkah `terjadwal` jatuh tempo pada jadwal `aktif`; KLAIM atomik per langkah (`UPDATE ... WHERE status = 'terjadwal'` + `lease_id` baru). Dua pemanggil bersamaan pada langkah yang sama ⇒
 *     tepat satu yang berhasil mengklaim (yang lain mendapat 0 baris). Idempotensi pesan: `messages.idempotency_key = 'fu-<stepId>'` (UNIQUE) sebagai lapis kedua.
 *  3. TITIK KOMIT (satu transaksi): kunci baris percakapan `FOR UPDATE` → jadwal → langkah, baca ulang SEMUA kondisi pada keadaan terbaru.
 *     Satu kondisi gagal ⇒ TIDAK kirim: peristiwa yang membatalkan periode diam ⇒ jadwal dibatalkan (`follow_up.cancelled`); aturan yang hanya menghalangi langkah ini ⇒ langkah `dilewati` (`follow_up.skipped`).
 *     Lolos ⇒ catat pesan `{source: 'follow_up', status: 'diproses'}` + langkah `dikirim` + audit `follow_up.committed` dalam transaksi yang sama.
 *  4. `executeSend` SESUDAH transaksi, dengan `preSend` yang membaca ulang kondisi dari database (tanpa cache) TEPAT sebelum panggilan Meta. Tanpa retry buta (kontrak #5): hasil tidak pasti ⇒ `belum_pasti` + tanda "perlu ditinjau".
 *
 * URUTAN KUNCI (pelajaran tinjauan KRM-01/R-01/DAI-02): hook pembatalan (`hooks.ts`, `ai-state`, `controls`, `texts`) dan titik komit memegang kunci percakapan LEBIH DULU, lalu jadwal, lalu langkah. Transaksi yang menulis
 * langkah/jadwal DI LUAR titik komit (penutupan pasca-kirim, penutupan di blok catch, `applyStop` tahap `sebelum_kirim`, semua langkah penyapu) TIDAK mengunci percakapan; agar tidak berpapasan terbalik dengan
 * `cancelFollowUps` (jadwal lalu langkah), mereka mengunci baris JADWAL lebih dulu (`lockSchedule`, di dalam `settleStep`) baru menyentuh langkah. Jadi tidak ada siklus tunggu: setiap pihak meminta kunci dalam urutan yang searah
 * (percakapan → jadwal → langkah; pihak tanpa kunci percakapan memulai dari jadwal) dan pihak yang memegang kunci jadwal/langkah tidak pernah meminta kunci percakapan sesudahnya (penulisan tanda tinjau
 * `flagReview` berjalan di luar transaksi apa pun). Satu pengecualian yang sengaja dibiarkan: pemulihan sewa (`UPDATE follow_up_steps` massal, penyapu langkah 3) hanya menyentuh baris langkah tanpa kunci jadwal.
 *
 * Semua jam memakai parameter `now` (BUKAN `now()` SQL) agar uji dengan simulasi waktu konsisten. Pembanding yang bersumber dari jam database (`messages.received_at`, `follow_up_schedules.created_at`) memakai DEFAULT now() basis data,
 * yaitu waktu AWAL transaksi (bukan jam dinding saat baris ditulis); `kill_switches.engaged_at` justru ditulis dari jam APLIKASI (`new Date()` di modul kill-switch, yang TIDAK diubah di PR ini). Perbandingan `engaged_at > created_at`
 * (riwayat kill switch) karena itu melintasi dua jam; keduanya berasal dari host yang sama atau disinkronkan NTP sehingga selisihnya diasumsikan kecil, dan tidak ada tes kemiringan jam. BATAS JUJUR, harus tertulis di ADR-0046 §9.
 * Pesan follow-up TIDAK mengubah `last_customer_message_at` (jendela layanan), TIDAK mematikan/menyalakan AI, dan BUKAN balasan admin maupun balasan AI.
 * Tanpa isi chat/teks pelanggan di audit/log (teks follow-up pun hanya dicatat sebagai id versi + panjang). Nomor pelanggan tidak pernah dicatat di sini (`executeSend` menyamarkannya).
 *
 * BATAS JUJUR (ADR-0046 §9): pemeriksaan `preSend` dan panggilan Meta tidak atomik terhadap database (celah milidetik hingga detik, sama dengan ADR-0040 §5); worker berdenyut ±60 detik; margin dan toleransi
 * keterlambatan adalah ASUMSI (`constants.ts`). Langkah `selesai` yang kemudian ditolak Meta lewat webhook status `failed` TIDAK diubah menjadi `gagal` oleh penyapu (bukti kebenaran = `messages.status`);
 * percakapan tetap ditandai `follow_up_gagal` oleh `flagFailedAfterAccept`.
 */
import { randomUUID } from "node:crypto";
import { and, asc, eq, gte, inArray, isNull, lt, lte, or, sql } from "drizzle-orm";
import { channelConnections, channels, contactIdentities, conversations, featureFlagOverrides, followUpSchedules, followUpSteps, messages } from "@/db/schema";
import { getDb, type Executor } from "@/db/client";
import { safeErrorLabel } from "@/lib/safe-error";
import { writeAudit, type AuditEntry } from "@/modules/audit";
import { checkAutomation, killSwitchSince } from "@/modules/kill-switch";
import { REVIEW_REASON, evaluateWindow, executeSend, markConversationForReview, processInboundBatch, recipientAllowed, type ReviewReason } from "@/modules/conversations-messages";
import { evaluateReplyLimit } from "@/modules/automation/reply-limit";
import { connectionVerified } from "@/modules/templates";
import { getMetaConfig } from "@/modules/whatsapp-adapter";
import { cancelFollowUps } from "./cancel";
import { FU_ACTOR_LABEL, FU_KILL_FEATURE, LATE_TOLERANCE_MIN, LEASE_MS, MAX_ATTEMPTS, reasonBase, type CancelReason } from "./constants";
import { getChatControls } from "./controls";
import { realCustomerMessage } from "./schedule";
import { getFollowUpSettings } from "./settings";
import { isTeamFollowUpReady, type ActiveText } from "./texts";
import { followUpTextProblem } from "./text-rules";
import { deadlineAt, isWithinSendHours } from "./timing";

type Conv = typeof conversations.$inferSelect;
type Sched = typeof followUpSchedules.$inferSelect;
type Step = typeof followUpSteps.$inferSelect;
type Conn = typeof channelConnections.$inferSelect;

export type RunSummary = { swept: number; claimed: number; sent: number; skipped: number; canceled: number; failed: number; uncertain: number };
/** Akhir pemrosesan satu langkah. `lost` = sewa/jadwal sudah bukan milik pemanggil (tidak ada yang ditulis); `deferred` = dikembalikan ke `terjadwal` (langkah sebelumnya belum selesai). */
export type StepOutcome = "sent" | "skipped" | "canceled" | "failed" | "uncertain" | "lost" | "deferred";
/**
 * Hasil penyapu. `swept` = jumlah baris yang diubah penyapu (semua jenis); sisanya rincian. `flagEnabled` = status flag saat penyapuan (dipakai `runDueFollowUps`; `false` juga bila flag TIDAK TERBACA).
 * `flagUnreadable` = baris flag gagal dibaca (galat DB/timeout): siklus dilewati seluruhnya, tidak ada yang dibatalkan dan tidak ada yang dikirim; dicoba lagi pada siklus berikutnya.
 */
export type SweepSummary = {
  flagEnabled: boolean; flagUnreadable: boolean; swept: number; canceledSchedules: number; recovered: number; exhausted: number; reconciledSent: number; reconciledFailed: number; reconciledUncertain: number; completed: number;
};

/** Penundaan pemrosesan yang masih wajar: langkah `dikirim` lebih muda dari ini tidak diselaraskan penyapu (pemrosesnya mungkin masih berjalan). Sama dengan `jobs.ts`. */
const RECONCILE_AFTER_MS = 30_000;
const SWEEP_BATCH = 200;
const STEP_ACTIVE = ["terjadwal", "diproses", "dikirim"] as const;
/** Pengurasan antrean masuk sebelum siklus follow-up: ukuran batch (sama dengan bawaan `processInboundBatch`) dan jumlah putaran maksimum per siklus (20 × 20 = 400 event). */
const INBOUND_DRAIN_BATCH = 20;
const INBOUND_DRAIN_MAX_ROUNDS = 20;

/**
 * Membaca flag `follow_up` SECARA KETAT: galat baca (timeout, pool habis, koneksi putus) DILEMPAR, bukan dianggap "mati". `isFeatureEnabled` fail-closed (galat ⇒ false) cocok untuk gerbang pengiriman,
 * tetapi tidak boleh dipakai untuk MEMBATALKAN: jadwal yang batal tidak pernah dihidupkan lagi (kontrak inti #7), jadi galat baca sesaat tidak boleh berubah menjadi pembatalan massal (R-03/DAI-05).
 * Baris tidak ada = flag mati (bawaan semua flag MATI, AGENTS §10.4); hanya `enabled = true` yang berarti menyala.
 */
async function readFollowUpFlagStrict(ex: Executor = getDb()): Promise<boolean> {
  const [r] = await ex.select({ enabled: featureFlagOverrides.enabled }).from(featureFlagOverrides).where(eq(featureFlagOverrides.key, "follow_up"));
  return r?.enabled === true;
}

/* ───────────────────────────── Evaluasi kondisi (titik komit DAN preSend) ───────────────────────────── */

type Stage = "komit" | "sebelum_kirim";
/**
 * `batal` = peristiwa membatalkan SELURUH periode diam (jadwal dibatalkan; kosakata `CancelReason`); `dilewati` = aturan hanya menghalangi langkah ini (kosakata `SkipReason`; langkah lain tetap dievaluasi pada waktunya);
 * `tunda` = langkah ini harus menunggu (dikembalikan ke `terjadwal` tanpa menghabiskan jatah percobaan): langkah sebelumnya belum selesai, atau flag `follow_up` gagal dibaca (galat baca ≠ flag mati).
 */
type Stop = { kind: "batal" | "dilewati" | "tunda"; reason: string };
type OkEval = { kind: "ok"; conv: Conv; sched: Sched; step: Step; text: ActiveText | null; conn: Conn; to: string; now: Date; checks: string[] };
type StopEval = { kind: "stop"; stop: Stop; conv: Conv; sched: Sched; step: Step; now: Date };
type LostEval = { kind: "hilang"; why: string };
type Eval = OkEval | StopEval | LostEval;

type EvalIn = { phase: Stage; stepId: string; scheduleId: string; conversationId: string; leaseId: string; messageId?: string; nowFn: () => Date };

/**
 * Satu fungsi untuk kedua tempat (titik komit dan `preSend`) supaya aturannya tidak pernah berbeda. Di titik komit baris dibaca dengan `FOR UPDATE` (percakapan → jadwal → langkah) dan `now` dievaluasi SETELAH kunci
 * didapat (ADR-0029: menunggu kunci tidak boleh membuat jam usang). Di `preSend` pembacaan segar tanpa kunci; pemeriksaan yang tidak bermakna sesudah pesan tercatat dilewati (teks, batas kirim otomatis [pesan ini
 * sendiri sudah terhitung], urutan langkah).
 * URUTAN: keadaan dasar → kondisi yang membatalkan periode diam (urut menurut kekuatan) → kondisi yang hanya melewati langkah ini.
 */
async function evaluate(ex: Executor, p: EvalIn): Promise<Eval> {
  const lock = p.phase === "komit";
  const cq = ex.select().from(conversations).where(eq(conversations.id, p.conversationId));
  const [conv] = lock ? await cq.for("update") : await cq;
  const now = p.nowFn();
  const sq = ex.select().from(followUpSchedules).where(eq(followUpSchedules.id, p.scheduleId));
  const [sched] = lock ? await sq.for("update") : await sq;
  const tq = ex.select().from(followUpSteps).where(eq(followUpSteps.id, p.stepId));
  const [step] = lock ? await tq.for("update") : await tq;
  if (!conv || !sched || !step) return { kind: "hilang", why: "baris_tidak_ada" };
  const fin = (stop: Stop): StopEval => ({ kind: "stop", stop, conv, sched, step, now });

  if (p.phase === "komit") {
    if (step.status !== "diproses" || step.leaseId !== p.leaseId) return { kind: "hilang", why: "sewa_hilang" }; // sewa kedaluwarsa dan diklaim pihak lain, atau dibatalkan/ditutup: bukan milik kita lagi
    if (sched.status !== "aktif") return { kind: "hilang", why: "jadwal_tidak_aktif" };
  } else {
    if (step.status !== "dikirim" || step.messageId !== p.messageId) return { kind: "hilang", why: "langkah_berubah" };
    if (sched.status !== "aktif") return fin({ kind: "batal", reason: sched.cancelReason ?? "jadwal_tidak_aktif" }); // dibatalkan sejak komit (hook/penyapu): alasan aslinya dipakai
  }
  const checks: string[] = [];

  // ── Kondisi yang membatalkan SELURUH periode diam ──
  // Galat BACA flag ≠ flag mati (R-03/DAI-05): hanya baris yang terbaca dengan `enabled` false (atau tanpa baris) yang membatalkan. Galat baca ⇒ langkah ditunda (titik komit: kembali `terjadwal`, jatah percobaan tidak
  // habis) atau dilewati (tahap sebelum kirim, pesan sudah tercatat dan TIDAK dikirim: arah aman). Di titik komit pembacaan dibungkus SAVEPOINT supaya galat SQL tidak membuat seluruh transaksi "aborted".
  let flagOn: boolean;
  try {
    flagOn = lock ? await ex.transaction((sp) => readFollowUpFlagStrict(sp)) : await readFollowUpFlagStrict(ex);
  } catch (e) {
    console.error(`[follow-up] flag follow_up tidak terbaca, langkah ${p.stepId} tidak dikirim pada percobaan ini: ${safeErrorLabel(e)}`); // tanpa isi chat
    return p.phase === "komit" ? fin({ kind: "tunda", reason: "flag_tidak_terbaca" }) : fin({ kind: "dilewati", reason: "flag_tidak_terbaca" });
  }
  if (!flagOn) return fin({ kind: "batal", reason: "flag_dimatikan" });
  checks.push("flag");
  if (conv.aiStatus !== "aktif") return fin({ kind: "batal", reason: `ai_off:${conv.aiOffReason ?? "tidak_diketahui"}` }); // prompt §7: AI Off apa pun, termasuk eskalasi
  if (conv.aiVersion !== sched.aiVersion) return fin({ kind: "batal", reason: "ai_berubah" }); // AI dimatikan lalu dinyalakan lagi: jadwal lama tidak dihidupkan
  checks.push("ai_aktif");
  if (conv.teamId !== sched.teamId) return fin({ kind: "batal", reason: "dialihkan_tim" }); // D-60: teks tim lama tidak boleh dikirim atas nama tim baru
  const team = await isTeamFollowUpReady(ex, sched.teamId);
  if (!team.enabled) return fin({ kind: "batal", reason: "tim_dinonaktifkan" });
  checks.push("tim");
  if (conv.reviewFlag !== null) return fin({ kind: "batal", reason: "perlu_ditinjau" }); // ASUMSI prompt §7: percakapan yang menunggu tindakan admin tidak menerima follow-up
  const target = { channelId: conv.channelId, feature: FU_KILL_FEATURE, chatId: conv.id };
  const ks = await checkAutomation(target, ex);
  if (ks.blocked) return fin({ kind: "batal", reason: `kill_switch:${ks.by}` });
  const ksh = await killSwitchSince(target, sched.createdAt, ex); // riwayat: kill switch yang pernah menyala sejak jadwal dibuat (walau sudah dilepas) tetap menghentikan; jadwal batal tidak dihidupkan lagi
  if (ksh.blocked) return fin({ kind: "batal", reason: `kill_switch:${ksh.by}` });
  checks.push("kill_switch");
  const ctl = await getChatControls(ex, conv.id);
  if (ctl.optedOut) return fin({ kind: "batal", reason: "opt_out" });
  if (ctl.paused) return fin({ kind: "batal", reason: "jeda_chat" });
  checks.push("kendali_chat");
  // Pelanggan menulis lagi sesudah pesan pemicu (semua jenis, termasuk reaksi/stiker dan pesan yang terlambat tiba; bukan history/pemberitahuan platform) ⇒ periode diam berakhir.
  const [newer] = await ex.select({ id: messages.id }).from(messages).where(and(
    eq(messages.conversationId, conv.id), realCustomerMessage,
    sql`(${messages.receivedAt}, ${messages.id}) > (SELECT t.received_at, t.id FROM messages t WHERE t.id = ${sched.triggerMessageId})`,
  )).limit(1);
  if (newer) return fin({ kind: "batal", reason: "pelanggan_membalas" });
  // Manusia/AI lain mengirim pesan keluar sesudah jadwal dibuat (balasan jawaban AI yang menjadi pemicu dikecualikan). `gagal` tidak dihitung (tidak sampai ke pelanggan), sama dengan pemeriksaan "sudah dijawab" AI.
  const [outAfter] = await ex.select({ source: messages.source }).from(messages).where(and(
    eq(messages.conversationId, conv.id), eq(messages.direction, "keluar"), sql`${messages.source} IN ('te_one','whatsapp_business_app','ai')`,
    sql`${messages.status} IS DISTINCT FROM 'gagal'`, sql`${messages.receivedAt} > ${sched.createdAt}`,
    sched.replyMessageId ? sql`${messages.id} <> ${sched.replyMessageId}` : sql`true`,
  )).orderBy(asc(messages.receivedAt), asc(messages.id)).limit(1);
  if (outAfter) return fin({ kind: "batal", reason: outAfter.source === "te_one" ? "admin_membalas" : outAfter.source === "whatsapp_business_app" ? "echo_hp" : "digantikan" });
  checks.push("pesan_lain");

  // ── Kondisi yang hanya melewati langkah ini ──
  const settings = await getFollowUpSettings(ex);
  const [ch] = await ex.select({ archivedAt: channels.archivedAt, isOperational: channels.isOperational }).from(channels).where(eq(channels.id, conv.channelId));
  if (!ch || ch.archivedAt) return fin({ kind: "dilewati", reason: "koneksi_tidak_siap" });
  if (ch.isOperational) return fin({ kind: "dilewati", reason: "channel_operasional" }); // AGENTS §3.1: Admisi/Hotline tidak pernah disentuh sebelum Tahap 9
  checks.push("channel");
  const last = conv.lastCustomerMessageAt;
  // Jendela layanan dari pesan pelanggan TERBUKTI terbaru (bukan dari waktu pemicu): terbuka dan masih sebelum batas T'+24j−30m (D-06). `evaluateWindow`, BUKAN `evaluateEligibility` (batas umur 10 menit membatalkan semuanya).
  if (!evaluateWindow(last, now).open || !last || now.getTime() >= deadlineAt(last).getTime()) return fin({ kind: "dilewati", reason: "jendela_tertutup" });
  checks.push("jendela");
  if (step.dueAt && now.getTime() - step.dueAt.getTime() > LATE_TOLERANCE_MIN * 60_000) return fin({ kind: "dilewati", reason: "terlambat" }); // ASUMSI ADR-0046: tidak dikirim jauh dari waktu yang dimaksud
  if (!isWithinSendHours(now, settings)) return fin({ kind: "dilewati", reason: "di_luar_jam_kirim" }); // batas SEBENARNYA [S, E) zona organisasi (perencanaan memakai E' = E − margin)
  checks.push("jam_kirim");
  let text: ActiveText | null = null;
  if (p.phase === "komit") {
    text = team.texts[step.step === 1 ? 1 : 2];
    if (!text) return fin({ kind: "dilewati", reason: "teks_belum_diisi" }); // D-60: teks contoh tidak pernah dipakai
    if (followUpTextProblem(text.body) !== null) return fin({ kind: "dilewati", reason: "teks_tidak_valid" }); // aturan isi bisa diperketat sesudah teks disimpan
    checks.push("teks");
  }
  const [conn] = await ex.select().from(channelConnections).where(eq(channelConnections.channelId, conv.channelId));
  if (!conn || !getMetaConfig().accessToken || !connectionVerified(conn)) return fin({ kind: "dilewati", reason: "koneksi_tidak_siap" }); // pemetaan terverifikasi (PR A `connectionVerified`)
  const [idn] = await ex.select({ v: contactIdentities.identityValue }).from(contactIdentities)
    .where(and(eq(contactIdentities.contactId, conv.contactId), eq(contactIdentities.identityType, "wa_id"))).orderBy(asc(contactIdentities.createdAt)).limit(1);
  if (!idn) return fin({ kind: "dilewati", reason: "tanpa_nomor_wa" });
  if (!(await recipientAllowed(ex, conn, idn.v))) return fin({ kind: "dilewati", reason: "penerima_tidak_diizinkan" }); // AGENTS §3.6: non-production/mode uji hanya ke daftar penerima uji
  checks.push("koneksi", "penerima");
  if (p.phase === "komit") {
    // D-29: untuk KEPUTUSAN follow-up, pesan otomatis `ai` DAN `follow_up` dihitung sebagai batas pengiriman otomatis; bila terlampaui langkah hanya DILEWATI (tanpa eskalasi, tanpa mematikan AI).
    // Jalur AI (`ai-reply.ts`, `jobs.ts`) TIDAK menghitung `follow_up`: follow-up tidak memakai jatah balasan AI (R-04).
    const rl = await evaluateReplyLimit(ex, conv.id, now, ["ai", "follow_up"]);
    if (rl.exceeded) return fin({ kind: "dilewati", reason: "batas_kirim_otomatis" });
    checks.push("batas_kirim");
    if (step.step === 2) {
      const [prev] = await ex.select({ status: followUpSteps.status }).from(followUpSteps).where(and(eq(followUpSteps.scheduleId, sched.id), eq(followUpSteps.step, 1)));
      if (prev && (prev.status === "gagal" || prev.status === "belum_pasti")) return fin({ kind: "dilewati", reason: "langkah_sebelumnya_gagal" }); // FU-1 gagal/tidak pasti ⇒ FU-2 tidak dijalankan
      if (prev && (STEP_ACTIVE as readonly string[]).includes(prev.status)) return fin({ kind: "tunda", reason: "langkah_sebelumnya_belum_selesai" }); // hasil FU-1 belum diketahui: tunggu, jangan menebak
      checks.push("langkah_sebelumnya");
    }
  }
  return { kind: "ok", conv, sched, step, text, conn, to: idn.v, now, checks };
}

/* ───────────────────────────── Penutupan langkah/jadwal ───────────────────────────── */

type Terminal = "selesai" | "dilewati" | "gagal" | "belum_pasti" | "batal";

/** Menutup jadwal (`selesai`) bila tidak ada lagi langkah aktif (`terjadwal`/`diproses`/`dikirim`). Jadwal yang sudah `batal` tidak disentuh. */
async function closeScheduleIfDone(ex: Executor, scheduleId: string, now: Date): Promise<boolean> {
  const r = await ex.update(followUpSchedules).set({ status: "selesai", updatedAt: now })
    .where(and(eq(followUpSchedules.id, scheduleId), eq(followUpSchedules.status, "aktif"),
      sql`NOT EXISTS (SELECT 1 FROM follow_up_steps st WHERE st.schedule_id = ${scheduleId}::uuid AND st.status IN ('terjadwal','diproses','dikirim'))`)).returning({ id: followUpSchedules.id });
  return r.length > 0;
}

type StepRef = Pick<Step, "id" | "scheduleId" | "conversationId" | "step">;
/**
 * `owner` = penjaga KEPEMILIKAN untuk penutupan di blok catch (KRM-03): status `diproses` hanya boleh ditutup bila `lease_id` = sewa pemanggil; status `dikirim` hanya bila `message_id` = pesan berkunci
 * idempotensi langkah ini (`fu-<stepId>`, dibandingkan lewat subquery DI DALAM pernyataan UPDATE yang sama sehingga tidak ada celah baca-lalu-tulis). Tanpa `owner` penutupan hanya dijaga oleh `from`.
 */
type SettleOpts = { audit?: boolean; stage?: string; extra?: Record<string, unknown>; owner?: { leaseId: string | null; messageKey: string } };

/**
 * Mengunci baris JADWAL (`FOR UPDATE`) sebelum menyentuh langkahnya. `cancelFollowUps` (hook, penyapu) mengunci jadwal lebih dulu lalu langkah; transaksi yang tidak mengunci percakapan harus searah dengan itu,
 * kalau tidak, penutupan FU-1 (yang juga menutup FU-2) dan pembatalan serentak saling menunggu (deadlock, KRM-01/R-01/DAI-02). Di titik komit kunci ini sudah dipegang (percakapan → jadwal → langkah): mengunci ulang
 * baris yang sudah dikunci transaksi yang sama tidak menunggu apa pun.
 */
async function lockSchedule(ex: Executor, scheduleId: string): Promise<void> {
  await ex.select({ id: followUpSchedules.id }).from(followUpSchedules).where(eq(followUpSchedules.id, scheduleId)).for("update");
}

/**
 * Memindahkan satu langkah ke status akhir, hanya bila statusnya masih salah satu dari `from` (penjaga serentak) dan, bila `o.owner` diisi, masih milik pemanggil. Baris jadwal DIKUNCI lebih dulu (`lockSchedule`).
 * Akibat berantai dalam executor yang sama: FU-1 `gagal`/`belum_pasti` ⇒ FU-2 `dilewati` (`langkah_sebelumnya_gagal`; tidak pernah menebak hasil FU-1); lalu jadwal ditutup bila tidak ada langkah aktif.
 * `audit` menulis `follow_up.skipped`/`follow_up.cancelled` tingkat langkah (alasan tanpa isi chat). Mengembalikan `false` bila tidak ada baris yang berubah (pihak lain sudah menutup/mengambil langkah).
 */
async function settleStep(ex: Executor, st: StepRef, status: Terminal, reason: string | null, now: Date, from: readonly string[], o: SettleOpts = {}): Promise<boolean> {
  await lockSchedule(ex, st.scheduleId);
  const mine = o.owner
    ? or(
      and(eq(followUpSteps.status, "diproses"), o.owner.leaseId ? eq(followUpSteps.leaseId, o.owner.leaseId) : sql`false`),
      and(eq(followUpSteps.status, "dikirim"), sql`${followUpSteps.messageId} = (SELECT m.id FROM messages m WHERE m.idempotency_key = ${o.owner.messageKey})`),
    )
    : undefined;
  const upd = await ex.update(followUpSteps).set({ status, reason, leaseId: null, lockedUntil: null, updatedAt: now })
    .where(and(eq(followUpSteps.id, st.id), inArray(followUpSteps.status, [...from]), mine)).returning({ id: followUpSteps.id });
  if (upd.length === 0) return false;
  if (o.audit && (status === "dilewati" || status === "batal") && reason) {
    await writeAudit(ex, {
      actorLabel: FU_ACTOR_LABEL, action: status === "dilewati" ? "follow_up.skipped" : "follow_up.cancelled", objectType: "follow_up_step", objectId: st.id, result: "denied",
      metadata: { conversationId: st.conversationId, scheduleId: st.scheduleId, step: st.step, reason, reasonBase: reasonBase(reason), stage: o.stage ?? "komit", ...(o.extra ?? {}) },
    });
  }
  if (st.step === 1 && (status === "gagal" || status === "belum_pasti")) {
    const sk = await ex.update(followUpSteps).set({ status: "dilewati", reason: "langkah_sebelumnya_gagal", leaseId: null, lockedUntil: null, updatedAt: now })
      .where(and(eq(followUpSteps.scheduleId, st.scheduleId), eq(followUpSteps.step, 2), eq(followUpSteps.status, "terjadwal"))).returning({ id: followUpSteps.id });
    for (const s of sk) {
      await writeAudit(ex, { actorLabel: FU_ACTOR_LABEL, action: "follow_up.skipped", objectType: "follow_up_step", objectId: s.id, result: "denied",
        metadata: { conversationId: st.conversationId, scheduleId: st.scheduleId, step: 2, reason: "langkah_sebelumnya_gagal", reasonBase: "langkah_sebelumnya_gagal", stage: o.stage ?? "komit" } });
    }
  }
  await closeScheduleIfDone(ex, st.scheduleId, now);
  return true;
}

/**
 * Menutup langkah dan menulis audit HASILNYA dalam satu transaksi, tetapi audit hanya ditulis bila penutupan benar-benar terjadi (DAI-04): bila pihak lain (penyapu rekonsiliasi) sudah menutup langkah lebih dulu,
 * `settleStep` mengembalikan `false` dan audit/tanda tinjau ganda tidak boleh muncul. Mengembalikan `true` hanya bila pemanggil yang menutup.
 */
async function closeWithAudit(st: StepRef, status: Terminal, reason: string | null, now: Date, from: readonly string[], audit: Pick<AuditEntry, "action" | "result" | "metadata">, o: SettleOpts = {}): Promise<boolean> {
  return getDb().transaction(async (tx) => {
    const ok = await settleStep(tx, st, status, reason, now, from, o);
    if (ok) await writeAudit(tx, { actorLabel: FU_ACTOR_LABEL, objectType: "follow_up_step", objectId: st.id, ...audit });
    return ok;
  });
}

/** Menerapkan keputusan berhenti (komit atau sebelum kirim) pada langkah, dalam executor pemanggil (di titik komit = transaksi yang menguncinya). */
async function applyStop(ex: Executor, e: StopEval, stage: Stage): Promise<StepOutcome> {
  const { stop, step, now } = e;
  const from = stage === "komit" ? ["diproses"] : ["dikirim"];
  if (stage === "sebelum_kirim") await lockSchedule(ex, step.scheduleId); // transaksi ini tidak mengunci percakapan: mulai dari JADWAL, searah dengan `cancelFollowUps` (di titik komit kunci sudah dipegang)
  if (stop.kind === "tunda" && stage === "komit") {
    // Kembalikan ke antrean tanpa menghabiskan jatah percobaan: ini bukan kegagalan, hanya menunggu (langkah sebelumnya belum selesai, atau flag `follow_up` gagal dibaca).
    await ex.update(followUpSteps).set({ status: "terjadwal", leaseId: null, lockedUntil: null, attempts: sql`GREATEST(${followUpSteps.attempts} - 1, 0)`, updatedAt: now })
      .where(and(eq(followUpSteps.id, step.id), eq(followUpSteps.status, "diproses"), eq(followUpSteps.leaseId, step.leaseId as string))); // `leaseId` sudah diverifikasi = milik pemanggil oleh `evaluate`
    return "deferred";
  }
  if (stop.kind === "batal") {
    // Seluruh periode diam dibatalkan (jadwal + langkah `terjadwal`/`diproses`; audit `follow_up.cancelled` oleh `cancelFollowUps`). Langkah yang SUDAH `dikirim` (tahap sebelum kirim) tidak disentuh olehnya: ditutup eksplisit.
    // Alasan berasal dari kosakata `CancelReason` (dengan akhiran `:detail`); pada tahap sebelum kirim ia dapat juga berasal dari `cancel_reason` yang tersimpan.
    await cancelFollowUps(ex, step.conversationId, stop.reason as CancelReason, { now });
    if (stage === "sebelum_kirim") await settleStep(ex, step, "batal", stop.reason, now, from, { audit: true, stage });
    return "canceled";
  }
  await settleStep(ex, step, "dilewati", stop.reason, now, from, { audit: true, stage });
  return "skipped";
}

/**
 * Menandai percakapan "perlu ditinjau" (alasan `follow_up_gagal`/`follow_up_belum_pasti`) dan mencatat hasilnya. Tidak pernah melempar: kegagalan menulis tanda tidak boleh mengubah status langkah dan terekam
 * di audit (`error: true`, dibedakan dari no-op yang sah `flagged: false`). Tanda tidak menimpa tanda lain dan hanya ditulis bila AI Aktif (`markConversationForReview`). Tanpa isi chat.
 */
async function flagReview(st: StepRef, reason: ReviewReason, detail: string, jalur: "pekerja" | "penyapu"): Promise<void> {
  const db = getDb();
  let flagged = false;
  let error = false;
  try { flagged = await markConversationForReview(db, st.conversationId, reason); } catch { error = true; }
  await writeAudit(db, {
    actorLabel: FU_ACTOR_LABEL, action: "follow_up.review_flagged", objectType: "conversation", objectId: st.conversationId,
    metadata: { reason, detail: detail.slice(0, 120), stepId: st.id, scheduleId: st.scheduleId, step: st.step, jalur, flagged, error },
  }).catch(() => undefined);
}

/* ───────────────────────────── Klaim dan pemrosesan satu langkah ───────────────────────────── */

/**
 * Klaim ATOMIK satu langkah: hanya bila masih `terjadwal`, sudah jatuh tempo (menurut `now`), dan jadwalnya `aktif`. `lease_id` baru dipakai titik komit untuk memastikan langkah masih milik pemanggil.
 * Dua pemanggil bersamaan: UPDATE kedua menunggu kunci baris lalu membaca ulang predikat (status sudah `diproses`) ⇒ 0 baris ⇒ `null`.
 */
export async function claimStep(stepId: string, now: Date): Promise<Step | null> {
  const [row] = await getDb().update(followUpSteps).set({
    status: "diproses", leaseId: randomUUID(), lockedUntil: new Date(now.getTime() + LEASE_MS), attempts: sql`${followUpSteps.attempts} + 1`, updatedAt: now,
  }).where(and(
    eq(followUpSteps.id, stepId), eq(followUpSteps.status, "terjadwal"), lte(followUpSteps.dueAt, now), lt(followUpSteps.attempts, MAX_ATTEMPTS),
    sql`EXISTS (SELECT 1 FROM follow_up_schedules s WHERE s.id = ${followUpSteps.scheduleId} AND s.status = 'aktif')`,
  )).returning();
  return row ?? null;
}

class LeaseLost extends Error { constructor() { super("sewa_hilang"); this.name = "LeaseLost"; } }
type Commit =
  | { kind: "hilang" }
  | { kind: "selesai"; outcome: StepOutcome }
  | { kind: "kirim"; messageId: string; conv: Conv; step: Step; text: ActiveText; conn: Conn; to: string };

/** Bukti pesan keluar langkah ini (pola `outboundRecorded` ai-reply): `tidak_diketahui` (bukti tak terbaca) diperlakukan seperti `ada` (konservatif). */
async function outboundRecorded(stepId: string): Promise<"ada" | "tidak_ada" | "tidak_diketahui"> {
  try {
    const [m] = await getDb().select({ id: messages.id }).from(messages).where(eq(messages.idempotencyKey, `fu-${stepId}`));
    return m ? "ada" : "tidak_ada";
  } catch { return "tidak_diketahui"; }
}

/**
 * Memproses SATU langkah yang sudah diklaim (`claimStep`). Tidak pernah melempar. Tidak ada retry buta (kontrak #5): hasil tidak pasti ⇒ `belum_pasti`; kegagalan ⇒ `gagal`; keduanya meninggalkan tanda
 * "perlu ditinjau" pada percakapan. `deps.now` untuk uji dengan simulasi waktu.
 */
export async function processStep(claimed: Step, deps: { now?: () => Date } = {}): Promise<StepOutcome> {
  const nowFn = deps.now ?? (() => new Date());
  const db = getDb();
  const leaseId = claimed.leaseId ?? "";
  const base: Omit<EvalIn, "phase"> = { stepId: claimed.id, scheduleId: claimed.scheduleId, conversationId: claimed.conversationId, leaseId, nowFn };
  const key = `fu-${claimed.id}`;
  try {
    // ── TITIK KOMIT: kondisi terbaru + pencatatan pesan dalam satu transaksi, percakapan terkunci ──
    const commit = await db.transaction(async (tx): Promise<Commit> => {
      const ev = await evaluate(tx, { ...base, phase: "komit" });
      if (ev.kind === "hilang") return { kind: "hilang" };
      if (ev.kind === "stop") return { kind: "selesai", outcome: await applyStop(tx, ev, "komit") };
      const { conv, sched, step, now } = ev;
      const text = ev.text as ActiveText; // pada tahap komit selalu terisi (dievaluasi di atas)
      const ins = await tx.insert(messages).values({ conversationId: conv.id, channelId: conv.channelId, direction: "keluar", source: "follow_up", type: "text", body: text.body, status: "diproses", idempotencyKey: key })
        .onConflictDoNothing({ target: messages.idempotencyKey }).returning({ id: messages.id });
      if (ins.length === 0) {
        // Pesan berkunci langkah ini SUDAH ada (idempotensi): jangan kirim lagi; tautkan agar penyapu menyelaraskan statusnya dengan bukti pesan.
        const [old] = await tx.select({ id: messages.id }).from(messages).where(eq(messages.idempotencyKey, key));
        if (old) await tx.update(followUpSteps).set({ status: "dikirim", messageId: old.id, textVersionId: text.id, sentAt: now, leaseId: null, lockedUntil: null, updatedAt: now })
          .where(and(eq(followUpSteps.id, step.id), eq(followUpSteps.status, "diproses"), eq(followUpSteps.leaseId, leaseId)));
        await writeAudit(tx, { actorLabel: FU_ACTOR_LABEL, action: "follow_up.skipped", objectType: "follow_up_step", objectId: step.id, result: "denied",
          metadata: { conversationId: conv.id, scheduleId: sched.id, step: step.step, reason: "sudah_dikirim_sebelumnya", reasonBase: "sudah_dikirim_sebelumnya", stage: "komit" } });
        return { kind: "selesai", outcome: "lost" };
      }
      const messageId = (ins[0] as { id: string }).id;
      const mv = await tx.update(followUpSteps).set({ status: "dikirim", messageId, textVersionId: text.id, sentAt: now, leaseId: null, lockedUntil: null, updatedAt: now })
        .where(and(eq(followUpSteps.id, step.id), eq(followUpSteps.status, "diproses"), eq(followUpSteps.leaseId, leaseId))).returning({ id: followUpSteps.id });
      if (mv.length === 0) throw new LeaseLost(); // tidak mungkin (baris terkunci dan sudah diverifikasi); rollback total bila terjadi: tidak ada pesan tanpa langkah
      await writeAudit(tx, { actorLabel: FU_ACTOR_LABEL, action: "follow_up.committed", objectType: "follow_up_step", objectId: step.id, metadata: {
        conversationId: conv.id, scheduleId: sched.id, teamId: sched.teamId, step: step.step, messageId, textVersionId: text.id, textVersionNo: text.versionNo, textLength: text.body.length,
        dueAt: step.dueAt?.toISOString() ?? null, attempt: step.attempts, checks: ev.checks,
      } });
      return { kind: "kirim", messageId, conv, step, text, conn: ev.conn, to: ev.to };
    }).catch((e) => { if (e instanceof LeaseLost) return { kind: "hilang" } as Commit; throw e; });
    if (commit.kind === "hilang") return "lost";
    if (commit.kind === "selesai") return commit.outcome;

    // ── Panggilan Meta: tepat satu kali; `preSend` membaca ulang kondisi dari database TEPAT sebelum kirim ──
    const { messageId, conv, step, text, conn, to } = commit;
    const pre: { ev: Eval | null } = { ev: null };
    const res = await executeSend({
      messageId, channelId: conv.channelId, conversationId: conv.id, conn, to, kind: "text", text: text.body, idempotencyKey: key,
      actor: { actorLabel: FU_ACTOR_LABEL }, auditObject: "automation",
      preSend: async () => {
        const ev = await evaluate(db, { ...base, phase: "sebelum_kirim", messageId });
        if (ev.kind === "ok") return null;
        pre.ev = ev;
        return ev.kind === "hilang" ? ev.why : reasonBase(ev.stop.reason); // kode alasan = kategori galat pesan `gagal` (belum ada panggilan Meta ⇒ gagal PASTI)
      },
    });

    if (res.status === "gagal") {
      // (a) preSend menolak: kirim batal PASTI; langkah ditutup sesuai alasan, TANPA tanda "perlu ditinjau" (bukan kegagalan pengiriman).
      if (pre.ev?.kind === "stop") { const stopEv = pre.ev; return await db.transaction((tx) => applyStop(tx, stopEv, "sebelum_kirim")); }
      if (pre.ev?.kind === "hilang") return "lost";
      // (b) jendela 24 jam menutup di antara komit dan kirim (pemeriksaan internal `executeSend`): batal PASTI, bukan kegagalan pengiriman.
      if (res.errorCategory === "jendela_layanan") {
        const now = nowFn();
        await db.transaction((tx) => settleStep(tx, step, "dilewati", "jendela_tertutup", now, ["dikirim"], { audit: true, stage: "sebelum_kirim" }));
        return "skipped";
      }
      // (c) kegagalan nyata (Meta menolak, batas kecepatan, parameter, dst.): langkah `gagal` + tanda. Tanpa retry.
      // Audit dan tanda tinjau HANYA bila pemanggil yang menutup langkah (DAI-04): penyapu rekonsiliasi dapat lebih dulu menutupnya dan menulis keduanya; hasilnya `lost`, tidak ada tulisan ganda.
      const cat = res.errorCategory ?? "gagal";
      const closed = await closeWithAudit(step, "gagal", cat, nowFn(), ["dikirim"], {
        action: "follow_up.failed", result: "failure", metadata: { conversationId: conv.id, scheduleId: step.scheduleId, step: step.step, messageId, category: cat },
      });
      if (!closed) return "lost";
      await flagReview(step, REVIEW_REASON.followUpGagal, cat, "pekerja");
      return "failed";
    }
    if (res.status === "belum_pasti" || res.status === "diproses") {
      const cat = res.errorCategory ?? "belum_pasti";
      const closed = await closeWithAudit(step, "belum_pasti", cat, nowFn(), ["dikirim"], {
        action: "follow_up.uncertain", result: "failure", metadata: { conversationId: conv.id, scheduleId: step.scheduleId, step: step.step, messageId, category: cat },
      });
      if (!closed) return "lost";
      await flagReview(step, REVIEW_REASON.followUpBelumPasti, cat, "pekerja");
      return "uncertain";
    }
    const done = await closeWithAudit(step, "selesai", null, nowFn(), ["dikirim"], {
      action: "follow_up.sent", metadata: { conversationId: conv.id, scheduleId: step.scheduleId, step: step.step, messageId, status: res.status },
    });
    return done ? "sent" : "lost";
  } catch (e) {
    // Galat tak terduga (pola ai-reply G4I07-R03): SEBELUM pesan tercatat ⇒ `gagal` (terbukti belum ada pesan); SESUDAH tercatat (atau bukti tak terbaca) ⇒ `belum_pasti`. Tidak pernah melempar ke pemanggil.
    // KEPEMILIKAN (KRM-03): penutupan di sini hanya berlaku bila langkah MASIH milik pemanggil — `diproses` dengan `lease_id` sewa ini, atau `dikirim` dengan pesan berkunci `fu-<stepId>` (`owner`). Pekerja yang tersendat
    // lebih dari masa sewa lalu melempar galat tidak boleh menutup langkah yang sudah diklaim ulang pekerja lain; tidak ada baris berubah ⇒ `lost` tanpa audit dan tanpa tanda tinjau.
    const label = safeErrorLabel(e);
    try {
      const rec = await outboundRecorded(claimed.id);
      const now = nowFn();
      const owner = { leaseId: claimed.leaseId, messageKey: key };
      if (rec === "tidak_ada") {
        const closed = await closeWithAudit(claimed, "gagal", `galat:${label}`, now, ["diproses"], {
          action: "follow_up.failed", result: "failure", metadata: { conversationId: claimed.conversationId, scheduleId: claimed.scheduleId, step: claimed.step, category: `galat:${label}` },
        }, { owner });
        if (!closed) return "lost";
        await flagReview(claimed, REVIEW_REASON.followUpGagal, `galat:${label}`, "pekerja");
        return "failed";
      }
      const closedUncertain = await closeWithAudit(claimed, "belum_pasti", `galat_sesudah_pencatatan:${label}`, now, ["diproses", "dikirim"], {
        action: "follow_up.uncertain", result: "failure", metadata: { conversationId: claimed.conversationId, scheduleId: claimed.scheduleId, step: claimed.step, category: `galat_sesudah_pencatatan:${label}` },
      }, { owner });
      if (!closedUncertain) return "lost";
      await flagReview(claimed, REVIEW_REASON.followUpBelumPasti, `galat_sesudah_pencatatan:${label}`, "pekerja");
      return "uncertain";
    } catch (e2) {
      console.error(`[follow-up] langkah ${claimed.id} gagal ditutup setelah galat (${label}): ${safeErrorLabel(e2)}`); // sewa kedaluwarsa memulihkan/menutupnya di penyapuan berikutnya
      return "failed";
    }
  }
}

/* ───────────────────────────── Penyapu ───────────────────────────── */

/**
 * Penyapuan per siklus (aman dijalankan bersamaan; semua pembaruan bersyarat):
 *  1. flag `follow_up` mati ⇒ batalkan SEMUA jadwal aktif (`flag_dimatikan`), per percakapan dalam transaksi sendiri;
 *  2. kill switch lewat SQL terhadap `kill_switches` (global, fitur `follow_up`, channel, chat; menyala SEKARANG atau `engaged_at` > `follow_up_schedules.created_at`) ⇒ batal `kill_switch:<cakupan>`.
 *     Jadwal yang batal TIDAK dihidupkan lagi walau kill switch dilepas (kontrak inti #7);
 *  3. langkah `diproses` bersewa kedaluwarsa tanpa pesan: kembali `terjadwal` (percobaan < batas) atau `gagal` `terlalu_banyak_percobaan` + tanda "perlu ditinjau";
 *  4. langkah `dikirim` berumur > 30 detik diselaraskan dengan status pesan (gagal ⇒ `gagal`, belum_pasti ⇒ `belum_pasti`, diterima ⇒ `selesai`) — pola `jobs.ts`;
 *  5. jadwal aktif tanpa langkah aktif ⇒ `selesai`.
 * Langkah 3–5 berjalan juga saat flag mati (hanya pembukuan, tidak mengirim apa pun).
 * Galat BACA flag (R-03/DAI-05) ≠ flag mati: baris flag dibaca dengan `readFollowUpFlagStrict`; bila pembacaan gagal, seluruh siklus dilewati (tidak ada pembatalan massal, tidak ada pengiriman: `flagEnabled: false`,
 * `flagUnreadable: true`) dan dicoba lagi pada siklus berikutnya. Pembatalan `flag_dimatikan` hanya bila baris terbaca dengan `enabled` false atau baris tidak ada.
 * Urutan kunci: lihat "URUTAN KUNCI" di kepala berkas; `cancelFollowUps` mengunci jadwal lalu langkah dan `settleStep` mengunci jadwal sebelum langkah, sehingga penyapu tidak berpapasan terbalik dengan hook pembatalan.
 */
export async function sweepFollowUps(now: Date = new Date()): Promise<SweepSummary> {
  const db = getDb();
  const s: SweepSummary = { flagEnabled: true, flagUnreadable: false, swept: 0, canceledSchedules: 0, recovered: 0, exhausted: 0, reconciledSent: 0, reconciledFailed: 0, reconciledUncertain: 0, completed: 0 };

  // 1 + 2: pembatalan
  try {
    s.flagEnabled = await readFollowUpFlagStrict(db);
  } catch (e) {
    console.error(`[follow-up] flag follow_up tidak terbaca, siklus penyapuan dilewati (tidak ada pembatalan): ${safeErrorLabel(e)}`); // tanpa isi chat
    return { ...s, flagEnabled: false, flagUnreadable: true };
  }
  if (!s.flagEnabled) {
    const convs = await db.selectDistinct({ conversationId: followUpSchedules.conversationId }).from(followUpSchedules).where(eq(followUpSchedules.status, "aktif")).limit(SWEEP_BATCH);
    for (const c of convs) s.canceledSchedules += (await db.transaction((tx) => cancelFollowUps(tx, c.conversationId, "flag_dimatikan", { now }))).canceled;
  } else {
    const hits = (await db.execute(sql`
      SELECT s.conversation_id, hit.scope AS scope
      FROM follow_up_schedules s
      CROSS JOIN LATERAL (
        SELECT CASE k.scope_type WHEN 'global' THEN 'global' ELSE k.scope_type || ':' || k.scope_ref END AS scope
        FROM kill_switches k
        WHERE (k.engaged OR k.engaged_at > s.created_at)
          AND (k.scope_type = 'global'
            OR (k.scope_type = 'feature' AND k.scope_ref = ${FU_KILL_FEATURE})
            OR (k.scope_type = 'channel' AND k.scope_ref = s.channel_id::text)
            OR (k.scope_type = 'chat' AND k.scope_ref = s.conversation_id::text))
        ORDER BY (k.scope_type = 'global') DESC, k.scope_type, k.scope_ref
        LIMIT 1) hit
      WHERE s.status = 'aktif'
      LIMIT ${SWEEP_BATCH}`)).rows as { conversation_id: string; scope: string }[];
    for (const h of hits) s.canceledSchedules += (await db.transaction((tx) => cancelFollowUps(tx, h.conversation_id, `kill_switch:${h.scope}`, { now }))).canceled;
  }

  // 3: sewa kedaluwarsa (proses mati sebelum titik komit): belum ada pesan ⇒ aman diulang selama jatah percobaan masih ada
  const rec = await db.update(followUpSteps).set({ status: "terjadwal", leaseId: null, lockedUntil: null, updatedAt: now })
    .where(and(eq(followUpSteps.status, "diproses"), lt(followUpSteps.lockedUntil, now), isNull(followUpSteps.messageId), lt(followUpSteps.attempts, MAX_ATTEMPTS))).returning({ id: followUpSteps.id });
  s.recovered = rec.length;
  const stale = await db.select({ id: followUpSteps.id, scheduleId: followUpSteps.scheduleId, conversationId: followUpSteps.conversationId, step: followUpSteps.step }).from(followUpSteps)
    .where(and(eq(followUpSteps.status, "diproses"), lt(followUpSteps.lockedUntil, now), isNull(followUpSteps.messageId), gte(followUpSteps.attempts, MAX_ATTEMPTS))).limit(SWEEP_BATCH);
  for (const st of stale) {
    const done = await db.transaction(async (tx) => {
      const ok = await settleStep(tx, st, "gagal", "terlalu_banyak_percobaan", now, ["diproses"]);
      if (ok) await writeAudit(tx, { actorLabel: FU_ACTOR_LABEL, action: "follow_up.failed", objectType: "follow_up_step", objectId: st.id, result: "failure", metadata: { conversationId: st.conversationId, scheduleId: st.scheduleId, step: st.step, category: "terlalu_banyak_percobaan", jalur: "penyapu" } });
      return ok;
    });
    if (done) { s.exhausted++; await flagReview(st, REVIEW_REASON.followUpGagal, "terlalu_banyak_percobaan", "penyapu"); }
  }

  // 4: penyelarasan `dikirim` dengan bukti pesan
  const sent = await db.select({ id: followUpSteps.id, scheduleId: followUpSteps.scheduleId, conversationId: followUpSteps.conversationId, step: followUpSteps.step, messageId: followUpSteps.messageId, ms: messages.status, cat: messages.errorCategory })
    .from(followUpSteps).innerJoin(messages, eq(messages.id, followUpSteps.messageId))
    .where(and(eq(followUpSteps.status, "dikirim"), lt(followUpSteps.updatedAt, new Date(now.getTime() - RECONCILE_AFTER_MS)), inArray(messages.status, ["diterima_api", "terkirim", "diterima", "dibaca", "gagal", "belum_pasti"]))).limit(SWEEP_BATCH);
  for (const r of sent) {
    const st: StepRef = r;
    const kind = r.ms === "gagal" ? "gagal" : r.ms === "belum_pasti" ? "belum_pasti" : "selesai";
    const done = await db.transaction(async (tx) => {
      const ok = await settleStep(tx, st, kind, kind === "selesai" ? null : (r.cat ?? kind), now, ["dikirim"]);
      if (ok) await writeAudit(tx, {
        actorLabel: FU_ACTOR_LABEL, action: kind === "selesai" ? "follow_up.sent" : kind === "gagal" ? "follow_up.failed" : "follow_up.uncertain", objectType: "follow_up_step", objectId: st.id, result: kind === "selesai" ? "success" : "failure",
        metadata: { conversationId: st.conversationId, scheduleId: st.scheduleId, step: st.step, messageId: r.messageId, status: r.ms, jalur: "penyapu" },
      });
      return ok;
    });
    if (!done) continue;
    if (kind === "selesai") s.reconciledSent++;
    else if (kind === "gagal") { s.reconciledFailed++; await flagReview(st, REVIEW_REASON.followUpGagal, r.cat ?? "gagal", "penyapu"); }
    else { s.reconciledUncertain++; await flagReview(st, REVIEW_REASON.followUpBelumPasti, r.cat ?? "belum_pasti", "penyapu"); }
  }

  // 5: jadwal tanpa langkah aktif
  const closed = await db.update(followUpSchedules).set({ status: "selesai", updatedAt: now })
    .where(and(eq(followUpSchedules.status, "aktif"), sql`NOT EXISTS (SELECT 1 FROM follow_up_steps st WHERE st.schedule_id = ${followUpSchedules.id} AND st.status IN ('terjadwal','diproses','dikirim'))`)).returning({ id: followUpSchedules.id });
  s.completed = closed.length;

  s.swept = s.canceledSchedules + s.recovered + s.exhausted + s.reconciledSent + s.reconciledFailed + s.reconciledUncertain + s.completed;
  return s;
}

/* ───────────────────────────── Penjalan per siklus ───────────────────────────── */

/**
 * Menguras antrean event masuk SEBELUM follow-up memilih/mengklaim langkah (R-02/T6-R7). Titik komit dan `preSend` hanya melihat tabel `messages`; balasan pelanggan yang webhooknya sudah tersimpan durable di
 * `inbound_events` tetapi belum di-ingest tidak terlihat oleh mereka, dan hook pembatalan baru berjalan saat ingest. Worker adalah satu loop sekuensial (batch masuk, lalu pemeliharaan; `runDueAutomationJobs` yang memanggil
 * model AI berjalan lebih dulu di pemeliharaan), jadi antrean bisa tertinggal puluhan detik. Pengurasan terbatas (paling banyak `INBOUND_DRAIN_MAX_ROUNDS` putaran, berhenti saat batch tidak penuh) dan galatnya TIDAK
 * menggagalkan runner. SISA CELAH (BATAS JUJUR, harus tertulis di ADR-0046 §9.1): event yang sedang `processing` pada worker/proses lain, event yang dikarantina atau gagal (menunggu backoff), dan webhook yang tiba di antara
 * pengurasan ini dan pengiriman tetap tidak terlihat; celah milidetik hingga detik antara pemeriksaan terakhir dan panggilan Meta tetap ada seperti pada ADR-0040 §5.
 */
export async function drainInboundQueue(): Promise<{ rounds: number; claimed: number }> {
  let rounds = 0, claimed = 0;
  try {
    while (rounds < INBOUND_DRAIN_MAX_ROUNDS) {
      const r = await processInboundBatch({ limit: INBOUND_DRAIN_BATCH });
      rounds++; claimed += r.claimed;
      if (r.claimed < INBOUND_DRAIN_BATCH) break; // batch tidak penuh ⇒ antrean yang dapat diklaim sudah habis
    }
  } catch (e) {
    console.error(`[follow-up] pengurasan antrean masuk gagal (siklus follow-up tetap berjalan): ${safeErrorLabel(e)}`); // tanpa isi chat/payload
  }
  return { rounds, claimed };
}

/**
 * Satu siklus worker follow-up (dipanggil `runMaintenance`). Urutan: (bila flag menyala) kuras antrean masuk → penyapuan → (bila flag menyala) klaim dan proses langkah jatuh tempo, berurutan menurut `due_at`, paling banyak `limit` langkah.
 * Flag mati ⇒ hanya penyapuan (jadwal aktif dibatalkan; tidak ada pengiriman dan antrean masuk tidak disentuh, perilaku Tahap 1–5 identik). Flag TIDAK TERBACA ⇒ siklus dilewati. Tidak melempar untuk kegagalan satu langkah.
 * `drainInbound: false` mematikan pengurasan (untuk uji yang sengaja menahan event di antrean). Pembacaan flag di sini hanya untuk memutuskan pengurasan; keputusan batal/kirim tetap dari `sweepFollowUps` dan `evaluate`.
 * Ringkasan: `swept` = baris yang diubah penyapu; `claimed` = langkah yang berhasil diklaim; `sent` = diterima penyedia (`diterima_api` atau lebih; BUKAN jaminan sampai/dibaca); `skipped` = langkah dilewati;
 * `canceled` = jadwal dibatalkan (penyapu + titik komit/preSend); `failed`/`uncertain` = langkah `gagal`/`belum_pasti` (termasuk hasil penyelarasan penyapu).
 */
export async function runDueFollowUps(o: { now?: Date; limit?: number; drainInbound?: boolean } = {}): Promise<RunSummary> {
  const nowFn = () => o.now ?? new Date();
  const sum: RunSummary = { swept: 0, claimed: 0, sent: 0, skipped: 0, canceled: 0, failed: 0, uncertain: 0 };
  if (o.drainInbound !== false) {
    const flagOn = await readFollowUpFlagStrict().catch(() => false); // galat baca ⇒ tidak menguras; `sweepFollowUps` menghadapi galat yang sama dan melewati siklus
    if (flagOn) await drainInboundQueue();
  }
  const sw = await sweepFollowUps(nowFn());
  sum.swept = sw.swept;
  sum.canceled += sw.canceledSchedules;
  sum.failed += sw.exhausted + sw.reconciledFailed;
  sum.uncertain += sw.reconciledUncertain;
  sum.sent += sw.reconciledSent;
  if (!sw.flagEnabled) return sum;

  const db = getDb();
  const due = await db.select({ id: followUpSteps.id }).from(followUpSteps)
    .innerJoin(followUpSchedules, eq(followUpSchedules.id, followUpSteps.scheduleId))
    .where(and(eq(followUpSteps.status, "terjadwal"), lte(followUpSteps.dueAt, nowFn()), eq(followUpSchedules.status, "aktif")))
    .orderBy(asc(followUpSteps.dueAt), asc(followUpSteps.step), asc(followUpSteps.id)).limit(o.limit ?? 20);
  for (const d of due) {
    const claimed = await claimStep(d.id, nowFn()); // pemanggil lain yang lebih dulu ⇒ null ⇒ dilewati (tepat satu pemroses per langkah)
    if (!claimed) continue;
    sum.claimed++;
    const outcome = await processStep(claimed, { now: nowFn }).catch((e) => { console.error(`[follow-up] langkah ${claimed.id} galat tak tertangani: ${safeErrorLabel(e)}`); return "failed" as StepOutcome; });
    if (outcome === "sent") sum.sent++;
    else if (outcome === "skipped") sum.skipped++;
    else if (outcome === "canceled") sum.canceled++;
    else if (outcome === "failed") sum.failed++;
    else if (outcome === "uncertain") sum.uncertain++;
  }
  return sum;
}
