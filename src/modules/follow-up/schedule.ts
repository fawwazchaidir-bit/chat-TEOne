/**
 * Pembuatan jadwal follow-up FU-1/FU-2 (Tahap 6 PR B1; ADR-0046 §5; prompt Tahap 6 §6 dan §9; D-06/D-07/D-58/D-59/D-60).
 *
 * EVENT-DRIVEN, TANPA BACKFILL (prompt §9): jadwal hanya lahir SESUDAH jawaban AI benar-benar diterima penyedia (`ai-reply.ts` memanggil `scheduleFollowUpAfterAiReply` setelah job
 * `selesai`). Tidak ada pemindaian percakapan lama, sehingga menyalakan flag `follow_up` tidak menjadwalkan apa pun untuk percakapan yang sudah ada.
 *
 * Satu transaksi dengan baris percakapan DIKUNCI (`FOR UPDATE`), jadi pembuatan jadwal serial dengan pembatalan (pesan pelanggan masuk, balasan admin, AI Off, pengalihan tim) yang memakai
 * kunci yang sama: bila pelanggan menulis tepat saat jawaban AI dikirim, salah satu menang secara atomik. Hasil tanpa jadwal TIDAK diaudit (setiap jawaban AI melewati fungsi ini; audit hanya
 * untuk jadwal yang benar-benar lahir, `follow_up.scheduled`). Tanpa isi chat/teks pelanggan di audit maupun log.
 *
 * Fungsi ini TIDAK mengirim apa pun dan tidak mengubah status AI. Pengiriman = `runner.ts`.
 */
import { and, desc, eq, gt, inArray, or, sql } from "drizzle-orm";
import { channels, conversations, followUpSchedules, followUpSteps, messages } from "@/db/schema";
import { getDb } from "@/db/client";
import { writeAudit } from "@/modules/audit";
import { isFeatureEnabled } from "@/modules/feature-flags";
import { checkAutomation } from "@/modules/kill-switch";
import { provenCustomerTime } from "@/modules/conversations-messages";
import { PLATFORM_NOTICE_RAW_TYPES } from "@/modules/whatsapp-adapter";
import { cancelFollowUps } from "./cancel";
import { FU_ACTOR_LABEL, FU_KILL_FEATURE } from "./constants";
import { getChatControls, recordCustomerOptOut } from "./controls";
import { OPT_OUT_BUTTON_RAW_TYPES } from "./hooks";
import { detectOptOutPhrase } from "./optout";
import { getFollowUpSettings } from "./settings";
import { isTeamFollowUpReady } from "./texts";
import { planFollowUp } from "./timing";

export type ScheduleArgs = {
  conversationId: string;
  /** Pesan pelanggan terakhir yang ada di konteks jawaban AI = pemicu (T). */
  coverageMessageId: string;
  /** Pesan keluar jawaban AI yang menjadi bukti "sudah dibalas". */
  replyMessageId: string;
  now?: Date;
};
export type ScheduleResult = { scheduleId: string | null; reason?: string };

/**
 * Pesan pelanggan nyata (bukan history, bukan pemberitahuan platform `system`/`request_welcome`) — dasar "pelanggan membalas" (prompt §7). Reaksi dan stiker TERMASUK (pelanggan yang bereaksi
 * berarti tidak diam; sama dengan hook `onCustomerMessageIngested`). Berbeda dengan `answerableCustomerMessage` AI (yang mengecualikan reaksi/stiker karena tidak dijawab). Dipakai juga `runner.ts`.
 */
export const realCustomerMessage = sql`(${messages.direction} = 'masuk' AND ${messages.source} = 'pelanggan' AND ${messages.isHistory} = false
  AND COALESCE(lower(${messages.rawType}), '') NOT IN (${sql.join(PLATFORM_NOTICE_RAW_TYPES.map((t) => sql`${t}`), sql`, `)}))`;

/**
 * Membuat jadwal untuk satu balasan AI. Mengembalikan `{ scheduleId, reason? }`:
 *  - `scheduleId: null` + `reason` = tidak ada jadwal (alasan: flag_mati, percakapan_tidak_ada, ai_tidak_aktif, tim_tidak_aktif, channel_operasional, channel_tidak_aktif, kill_switch:*, dijeda, opt_out,
 *    perlu_ditinjau, pemicu_tidak_sah, tanpa_waktu_terbukti, balasan_tidak_sah, sudah_berubah);
 *  - `reason: "sudah_ada"` = pemicu yang sama sudah punya jadwal (idempoten: UNIQUE(trigger_message_id)); `scheduleId` = jadwal yang ada;
 *  - `reason: "tanpa_langkah_terjadwal"` = jadwal dibuat tetapi kedua langkah dilewati saat perencanaan (jadwal langsung `selesai`; alasan per langkah ada di baris langkah).
 */
export async function scheduleFollowUpAfterAiReply(a: ScheduleArgs): Promise<ScheduleResult> {
  // Flag mati ⇒ keluar sebelum membuka transaksi: perilaku Tahap 1–5 identik (satu pembacaan flag).
  if (!(await isFeatureEnabled("follow_up"))) return { scheduleId: null, reason: "flag_mati" };

  return getDb().transaction(async (tx): Promise<ScheduleResult> => {
    const [conv] = await tx.select().from(conversations).where(eq(conversations.id, a.conversationId)).for("update");
    // Jam dievaluasi SETELAH kunci didapat (pola ADR-0029: menunggu kunci tidak boleh membuat jam usang). `a.now` hanya untuk uji dengan simulasi waktu.
    const now = a.now ?? new Date();
    if (!conv) return { scheduleId: null, reason: "percakapan_tidak_ada" };

    // Idempoten lebih dulu: pemanggilan ulang untuk pemicu yang sama tidak boleh membatalkan jadwalnya sendiri (`digantikan`) lalu gagal menyisipkan.
    const [dup] = await tx.select({ id: followUpSchedules.id }).from(followUpSchedules).where(eq(followUpSchedules.triggerMessageId, a.coverageMessageId));
    if (dup) return { scheduleId: dup.id, reason: "sudah_ada" };

    // ── Kelayakan percakapan ──
    if (conv.aiStatus !== "aktif") return { scheduleId: null, reason: "ai_tidak_aktif" }; // §7: AI Off apa pun ⇒ tidak ada follow-up (batas jujur ADR-0046 §9)
    if (conv.reviewFlag !== null) return { scheduleId: null, reason: "perlu_ditinjau" }; // ASUMSI prompt §7: percakapan yang menunggu tindakan admin tidak mendapat follow-up
    const [ch] = await tx.select({ isOperational: channels.isOperational, archivedAt: channels.archivedAt }).from(channels).where(eq(channels.id, conv.channelId));
    if (!ch || ch.archivedAt) return { scheduleId: null, reason: "channel_tidak_aktif" };
    if (ch.isOperational) return { scheduleId: null, reason: "channel_operasional" }; // AGENTS §3.1: Admisi/Hotline tidak disentuh sebelum Tahap 9
    // D-60: tim pemegang = `conversations.team_id` SAAT INI (bukan nomor channel). Tanpa tim, atau tim belum diaktifkan/belum punya teks sah ⇒ tidak ada jadwal.
    if (!conv.teamId) return { scheduleId: null, reason: "tim_tidak_aktif" };
    const team = await isTeamFollowUpReady(tx, conv.teamId);
    if (!team.ready) return { scheduleId: null, reason: "tim_tidak_aktif" };
    const ctl = await getChatControls(tx, conv.id);
    if (ctl.optedOut) return { scheduleId: null, reason: "opt_out" }; // D-61: sampai admin mencabut eksplisit
    // Permintaan berhenti yang datang SEBELUM flag menyala (hook ingest tidak mendeteksi saat flag mati; ADR-0047 §3): pindai pesan teks pelanggan nyata terdahulu pada percakapan ini,
    // DAN (P108-4; ADR-0047 §3b) pesan TOMBOL balasan cepat/interaktif (type `unsupported`, raw_type `button`/`interactive`) yang teksnya tersimpan di `body` — paritas dengan hook ingest.
    // Cocok ⇒ catat opt-out (sumber `pelanggan`) dan JANGAN membuat jadwal. Dibatasi 200 pesan terbaru; hanya frasa dari daftar pengaturan yang tercatat (bukan isi pesan).
    // PENCABUTAN (KRM-02/DAI-01/T6-R1): bila admin pernah mencabut opt-out, hanya pesan yang diterima SESUDAH pencabutan terakhir (`opt_out_revoked_at`) yang dipindai; pesan "stop" lama yang sudah dicabut tidak
    // boleh menghidupkan opt-out kembali. Pesan baru sesudah pencabutan tetap ditangani hook (flag menyala) maupun pemindaian ini. Batas jujur: pencabutan memakai jam aplikasi, `received_at` jam basis data.
    const settings = await getFollowUpSettings(tx);
    const past = await tx.select({ id: messages.id, body: messages.body }).from(messages).where(and(
      eq(messages.conversationId, conv.id), realCustomerMessage,
      or(eq(messages.type, "text"), and(eq(messages.type, "unsupported"), inArray(sql`lower(${messages.rawType})`, [...OPT_OUT_BUTTON_RAW_TYPES]))),
      sql`${messages.body} IS NOT NULL`,
      ctl.optOutRevokedAt ? gt(messages.receivedAt, ctl.optOutRevokedAt) : undefined,
    )).orderBy(desc(messages.receivedAt), desc(messages.id)).limit(200);
    for (const m of past) {
      const phrase = detectOptOutPhrase(m.body ?? "", settings.optOutPhrases);
      if (phrase !== null) { await recordCustomerOptOut(tx, { conversationId: conv.id, messageId: m.id, phrase, now }); return { scheduleId: null, reason: "opt_out" }; }
    }
    if (ctl.paused) return { scheduleId: null, reason: "dijeda" };
    const ks = await checkAutomation({ channelId: conv.channelId, feature: FU_KILL_FEATURE, chatId: conv.id }, tx);
    if (ks.blocked) return { scheduleId: null, reason: `kill_switch:${ks.by}` }; // kill switch tidak pernah dilewati; jadwal baru tidak lahir saat menyala

    // ── Pemicu (T) harus pesan pelanggan nyata dengan waktu TERBUKTI ──
    const [trig] = await tx.select().from(messages).where(eq(messages.id, a.coverageMessageId));
    if (!trig || trig.conversationId !== conv.id || trig.direction !== "masuk" || trig.source !== "pelanggan" || trig.isHistory) return { scheduleId: null, reason: "pemicu_tidak_sah" };
    // Kontrak inti #3 + G2-A02: hanya cap waktu PENYEDIA yang terbaca dan tidak di masa depan melebihi toleransi jam yang boleh menjadi dasar waktu. Waktu kedatangan server BUKAN bukti.
    const triggerAt = trig.providerTs ? provenCustomerTime(trig.providerTs.toISOString(), now) : null;
    if (!triggerAt) return { scheduleId: null, reason: "tanpa_waktu_terbukti" };

    // ── Balasan AI harus ada, milik percakapan ini, bersumber `ai` ──
    const [reply] = await tx.select().from(messages).where(eq(messages.id, a.replyMessageId));
    if (!reply || reply.conversationId !== conv.id || reply.direction !== "keluar" || reply.source !== "ai") return { scheduleId: null, reason: "balasan_tidak_sah" };

    // ── Keadaan sudah berubah? Urutan (received_at, id) seperti pemeriksaan "ada pesan lebih baru" pipeline AI ──
    const [newerCustomer] = await tx.select({ id: messages.id }).from(messages).where(and(
      eq(messages.conversationId, conv.id), realCustomerMessage,
      sql`(${messages.receivedAt}, ${messages.id}) > (SELECT t.received_at, t.id FROM messages t WHERE t.id = ${trig.id})`,
    )).limit(1);
    if (newerCustomer) return { scheduleId: null, reason: "sudah_berubah" }; // pelanggan menulis lagi: periode diam baru dihitung dari balasan AI berikutnya
    const [adminAfter] = await tx.select({ id: messages.id }).from(messages).where(and(
      eq(messages.conversationId, conv.id), eq(messages.direction, "keluar"), sql`${messages.source} IN ('te_one','whatsapp_business_app')`,
      sql`${messages.status} IS DISTINCT FROM 'gagal'`,
      sql`(${messages.receivedAt}, ${messages.id}) > (SELECT t.received_at, t.id FROM messages t WHERE t.id = ${reply.id})`,
    )).limit(1);
    if (adminAfter) return { scheduleId: null, reason: "sudah_berubah" }; // manusia sudah membalas sesudah AI (AI Off biasanya ikut berubah; ini penjaga berlapis)

    // ── Perencanaan waktu (fungsi murni; zona organisasi eksplisit, tidak bergantung zona proses) ──
    const plan = planFollowUp({ triggerAt, now, settings });

    // Jadwal aktif lama (mis. dari pemicu sebelumnya yang belum dibatalkan hook) digantikan SEBELUM menyisipkan: indeks unik parsial membatasi satu jadwal aktif per percakapan.
    await cancelFollowUps(tx, conv.id, "digantikan", { now });

    const planSnapshot = {
      settings: { sendStartMinute: settings.sendStartMinute, sendEndMinute: settings.sendEndMinute, fu1OffsetMinutes: settings.fu1OffsetMinutes, timezone: settings.timezone },
      plan: { steps: plan.steps.map((s) => ({ step: s.step, dueAt: s.dueAt?.toISOString() ?? null, skipReason: s.skipReason })), closesAt: plan.closesAt.toISOString(), deadlineAt: plan.deadlineAt.toISOString() },
      computedAt: now.toISOString(),
    };
    // `created_at` memakai jam database (DEFAULT now() = waktu AWAL transaksi ini, bukan waktu baris disisipkan), sama dengan `messages.received_at` yang dibandingkan terhadapnya (pesan sesudah jadwal). `kill_switches.engaged_at`
    // yang juga dibandingkan terhadapnya (riwayat kill switch) ditulis dari jam APLIKASI (`new Date()` di modul kill-switch): perbandingannya melintasi dua jam yang diasumsikan berselisih kecil (host/NTP sama). BATAS JUJUR (harus tertulis di ADR-0046 §9).
    const [sched] = await tx.insert(followUpSchedules).values({
      conversationId: conv.id, channelId: conv.channelId, teamId: conv.teamId, triggerMessageId: trig.id, triggerAt, replyMessageId: reply.id, aiVersion: conv.aiVersion, planSnapshot,
    }).onConflictDoNothing({ target: followUpSchedules.triggerMessageId }).returning({ id: followUpSchedules.id });
    if (!sched) { // pemicu yang sama disisipkan serentak (kunci percakapan membuat ini hampir mustahil): perlakukan sebagai idempoten
      const [again] = await tx.select({ id: followUpSchedules.id }).from(followUpSchedules).where(eq(followUpSchedules.triggerMessageId, trig.id));
      return { scheduleId: again?.id ?? null, reason: "sudah_ada" };
    }

    await tx.insert(followUpSteps).values(plan.steps.map((s) => ({
      scheduleId: sched.id, conversationId: conv.id, step: s.step,
      dueAt: s.skipReason ? null : s.dueAt, status: s.skipReason ? "dilewati" : "terjadwal", reason: s.skipReason,
    })));
    const anyScheduled = plan.steps.some((s) => !s.skipReason);
    if (!anyScheduled) await tx.update(followUpSchedules).set({ status: "selesai", updatedAt: now }).where(and(eq(followUpSchedules.id, sched.id), eq(followUpSchedules.status, "aktif")));

    await writeAudit(tx, {
      actorLabel: FU_ACTOR_LABEL, action: "follow_up.scheduled", objectType: "follow_up_schedule", objectId: sched.id,
      metadata: {
        conversationId: conv.id, teamId: conv.teamId, aiVersion: conv.aiVersion, triggerMessageId: trig.id, replyMessageId: reply.id, triggerAt: triggerAt.toISOString(),
        steps: plan.steps.map((s) => ({ step: s.step, dueAt: s.dueAt?.toISOString() ?? null, skipReason: s.skipReason })), deadlineAt: plan.deadlineAt.toISOString(), timezone: settings.timezone,
      },
    });
    return anyScheduled ? { scheduleId: sched.id } : { scheduleId: sched.id, reason: "tanpa_langkah_terjadwal" };
  });
}
