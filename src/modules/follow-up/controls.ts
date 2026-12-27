/**
 * Kendali follow-up per percakapan (Tahap 6 PR B1; ADR-0046, ADR-0047; D-61): JEDA oleh admin dan OPT-OUT (oleh pelanggan atau ditandai manual oleh admin).
 * Percakapan = pasangan kontak–channel (kontrak inti #2), jadi opt-out berlaku "di channel itu". Opt-out BERLAKU SAMPAI admin mencabutnya secara eksplisit dan teraudit.
 * Opt-out TIDAK mematikan AI dan TIDAK mengirim pesan konfirmasi (D-61); jeda dan opt-out TIDAK pernah menghidupkan kembali jadwal yang sudah batal (jadwal baru hanya lahir dari balasan AI berikutnya).
 *
 * Fungsi admin (`setFollowUpPaused`, `setFollowUpOptOut`): flag `follow_up` (404 FEATURE_DISABLED sebelum izin) → akses percakapan lewat `getConversationForAction(..., "followup")`
 * (izin `followup.control` pada channel percakapan ATAU akses percakapan yang dialihkan ke tim pengguna, kontrak inti #1) → transaksi dengan baris percakapan DIKUNCI.
 * Berkas ini impor `access.ts` langsung (bukan barrel `conversations-messages`) agar tidak membentuk siklus: ingest → follow-up/hooks → controls.
 */
import { eq, isNull } from "drizzle-orm";
import { followUpChatControls } from "@/db/schema";
import { getDb, type Executor } from "@/db/client";
import { auditFor, writeAudit } from "@/modules/audit";
import { getConversationForAction } from "@/modules/conversations-messages/access";
import type { Ctx } from "@/modules/shared/context";
import { cancelFollowUps } from "./cancel";
import { FU_ACTOR_LABEL } from "./constants";
import { needFollowUp } from "./settings";

/**
 * `optOutRevokedAt` = waktu pencabutan opt-out TERAKHIR oleh admin (`null` = tidak pernah dicabut). Dipakai pemindaian opt-out historis di `schedule.ts`: hanya pesan SESUDAH waktu ini yang dipindai, supaya pesan "stop"
 * lama yang sudah dicabut tidak menghidupkan opt-out kembali (KRM-02/DAI-01/T6-R1). Nilainya BERTAHAN walau opt-out ditandai lagi (secara manual atau lewat pesan baru): yang menentukan adalah pencabutan terakhir.
 */
export type ChatControls = { paused: boolean; pausedAt: Date | null; optedOut: boolean; optedOutAt: Date | null; optOutSource: "pelanggan" | "admin" | null; optOutRevokedAt: Date | null };

type ControlsRow = typeof followUpChatControls.$inferSelect;
const NONE: ChatControls = { paused: false, pausedAt: null, optedOut: false, optedOutAt: null, optOutSource: null, optOutRevokedAt: null };
const toControls = (r: ControlsRow | undefined): ChatControls =>
  r
    ? {
        paused: r.pausedAt !== null, pausedAt: r.pausedAt,
        optedOut: r.optedOutAt !== null, optedOutAt: r.optedOutAt,
        optOutSource: r.optOutSource === "pelanggan" || r.optOutSource === "admin" ? r.optOutSource : null,
        optOutRevokedAt: r.optOutRevokedAt,
      }
    : { ...NONE };

/** Kendali satu percakapan. Tanpa baris = tidak dijeda dan tidak opt-out. Tanpa gerbang flag/izin (dipakai titik komit worker dan layanan). */
export async function getChatControls(ex: Executor, conversationId: string): Promise<ChatControls> {
  const [r] = await ex.select().from(followUpChatControls).where(eq(followUpChatControls.conversationId, conversationId));
  return toControls(r);
}

export type PauseResult = { paused: boolean; changed: boolean; canceled: number };

/**
 * Jeda/lanjutkan follow-up untuk SATU percakapan. Menjeda membatalkan jadwal aktifnya (`jeda_chat`); melanjutkan jeda hanya mengizinkan jadwal BARU dan TIDAK menghidupkan yang batal.
 * Idempoten: keadaan yang sama tidak diaudit ulang. Pada jalur menjeda, `cancelFollowUps` tetap dipanggil walau keadaan tidak berubah (satu UPDATE berindeks; aman bila ada jadwal tersisa).
 */
export async function setFollowUpPaused(ctx: Ctx, conversationId: string, paused: boolean): Promise<PauseResult> {
  await needFollowUp();
  return getDb().transaction(async (tx) => {
    const conv = await getConversationForAction(ctx, conversationId, "followup", { ex: tx, lock: true });
    const now = new Date();
    const cur = await getChatControls(tx, conv.id);
    const changed = cur.paused !== paused;
    if (changed) {
      if (paused) {
        await tx.insert(followUpChatControls).values({ conversationId: conv.id, pausedAt: now, pausedBy: ctx.user.id })
          .onConflictDoUpdate({ target: followUpChatControls.conversationId, set: { pausedAt: now, pausedBy: ctx.user.id, updatedAt: now } });
      } else {
        await tx.update(followUpChatControls).set({ pausedAt: null, pausedBy: null, updatedAt: now }).where(eq(followUpChatControls.conversationId, conv.id));
      }
      await writeAudit(tx, { ...auditFor(ctx), action: paused ? "follow_up.paused" : "follow_up.resumed", objectType: "conversation", objectId: conv.id, metadata: { conversationId: conv.id, channelId: conv.channelId } });
    }
    const canceled = paused ? (await cancelFollowUps(tx, conv.id, "jeda_chat", { now, audit: auditFor(ctx) })).canceled : 0;
    return { paused, changed, canceled };
  });
}

export type OptOutResult = { optedOut: boolean; changed: boolean; canceled: number };

/**
 * Tandai/cabut opt-out SECARA MANUAL oleh admin (D-61). Menandai ⇒ sumber `admin`, jadwal aktif dibatalkan (`opt_out`), audit `follow_up.opt_out_set`; kolom `opt_out_revoked_at` TIDAK dikosongkan
 * (pencabutan terakhir tetap menjadi batas pemindaian historis).
 * Mencabut ⇒ mengosongkan kolom opt-out, mengisi `opt_out_revoked_at` = sekarang, dan mengaudit `follow_up.opt_out_revoked` (metadata: sumber sebelumnya); jadwal lama TIDAK dihidupkan. Pemindaian opt-out
 * historis di `schedule.ts` hanya memeriksa pesan yang diterima SESUDAH `opt_out_revoked_at`, jadi pesan "stop" lama tidak mengembalikan opt-out yang sudah dicabut (KRM-02). Opt-out yang dicatat dari pesan
 * pelanggan dapat dicabut dengan jalur yang sama (hanya admin berizin; teraudit). Idempoten: keadaan yang sama tidak diaudit ulang.
 * BATAS JUJUR: `opt_out_revoked_at` ditulis dari jam APLIKASI (`new Date()`), sedangkan `messages.received_at` memakai jam basis data (awal transaksi ingest); selisih jam kecil (host/NTP yang sama) dianggap dapat diabaikan.
 */
export async function setFollowUpOptOut(ctx: Ctx, conversationId: string, optedOut: boolean): Promise<OptOutResult> {
  await needFollowUp();
  return getDb().transaction(async (tx) => {
    const conv = await getConversationForAction(ctx, conversationId, "followup", { ex: tx, lock: true });
    const now = new Date();
    const [row] = await tx.select().from(followUpChatControls).where(eq(followUpChatControls.conversationId, conv.id));
    const cur = toControls(row);
    let changed = false;
    if (optedOut) {
      if (!cur.optedOut) {
        // Upsert atomik (WHERE opted_out_at IS NULL): bila pelanggan sempat mencatat opt-out serentak, sumber/waktu semula tidak ditimpa dan audit tidak ganda.
        const done = await tx.insert(followUpChatControls)
          .values({ conversationId: conv.id, optedOutAt: now, optOutSource: "admin", optOutBy: ctx.user.id })
          .onConflictDoUpdate({
            target: followUpChatControls.conversationId,
            set: { optedOutAt: now, optOutSource: "admin", optOutMessageId: null, optOutPhrase: null, optOutBy: ctx.user.id, updatedAt: now },
            setWhere: isNull(followUpChatControls.optedOutAt),
          })
          .returning({ conversationId: followUpChatControls.conversationId });
        changed = done.length > 0;
        if (changed) await writeAudit(tx, { ...auditFor(ctx), action: "follow_up.opt_out_set", objectType: "conversation", objectId: conv.id, metadata: { conversationId: conv.id, channelId: conv.channelId, source: "admin" } });
      }
    } else if (cur.optedOut) {
      await tx.update(followUpChatControls)
        .set({ optedOutAt: null, optOutSource: null, optOutMessageId: null, optOutPhrase: null, optOutBy: null, optOutRevokedAt: now, updatedAt: now })
        .where(eq(followUpChatControls.conversationId, conv.id));
      changed = true;
      await writeAudit(tx, {
        ...auditFor(ctx), action: "follow_up.opt_out_revoked", objectType: "conversation", objectId: conv.id,
        metadata: { conversationId: conv.id, channelId: conv.channelId, previousSource: cur.optOutSource, previousOptedOutAt: cur.optedOutAt?.toISOString() ?? null },
      });
    }
    const canceled = optedOut ? (await cancelFollowUps(tx, conv.id, "opt_out", { now, audit: auditFor(ctx) })).canceled : 0;
    return { optedOut, changed, canceled };
  });
}

/**
 * Catat opt-out yang dinyatakan PELANGGAN lewat pesannya (frasa dari daftar pengaturan, D-61). Jalur SISTEM: fungsi ini sendiri TANPA gerbang flag dan izin, tetapi pemanggilnya TIDAK memanggilnya
 * saat flag `follow_up` mati: `hooks.ts` hanya mendeteksi dan mencatat bila flag menyala (Tahap 1–5 tidak berubah perilakunya; saat flag mati tidak ada baris kendali yang ditulis). Permintaan berhenti yang datang
 * SEBELUM flag menyala ditangani pemindaian historis di `schedule.ts` (saat jadwal akan dibuat), yang juga memanggil fungsi ini. Dipanggil DI DALAM transaksi ingest pesan pelanggan (hook) atau transaksi penjadwal.
 * Tidak menyentuh `opt_out_revoked_at` (batas pemindaian dari pencabutan admin terakhir tetap berlaku).
 *
 * Idempoten dan aman serentak: satu pernyataan upsert atomik (`WHERE opted_out_at IS NULL`); sudah opt-out ⇒ `{ recorded: false }` tanpa menimpa sumber/waktu semula dan tanpa audit ganda.
 * PEMBATALAN JADWAL tidak dilakukan di sini: pemanggil (`hooks.ts`) memanggil `cancelFollowUps(..., "opt_out")` setelah ini, supaya pembatalan berlaku juga bila opt-out sudah tercatat sebelumnya.
 * Audit tanpa isi pesan: hanya frasa dari daftar (bukan teks pelanggan) dan id pesan; aktor `sistem:follow-up`.
 */
export async function recordCustomerOptOut(tx: Executor, a: { conversationId: string; messageId: string; phrase: string; now?: Date }): Promise<{ recorded: boolean }> {
  const now = a.now ?? new Date();
  const phrase = a.phrase.slice(0, 40);
  const done = await tx.insert(followUpChatControls)
    .values({ conversationId: a.conversationId, optedOutAt: now, optOutSource: "pelanggan", optOutMessageId: a.messageId, optOutPhrase: phrase })
    .onConflictDoUpdate({
      target: followUpChatControls.conversationId,
      set: { optedOutAt: now, optOutSource: "pelanggan", optOutMessageId: a.messageId, optOutPhrase: phrase, optOutBy: null, updatedAt: now },
      setWhere: isNull(followUpChatControls.optedOutAt),
    })
    .returning({ conversationId: followUpChatControls.conversationId });
  if (done.length === 0) return { recorded: false };
  await writeAudit(tx, {
    actorLabel: FU_ACTOR_LABEL, action: "follow_up.opt_out_set", objectType: "conversation", objectId: a.conversationId,
    metadata: { conversationId: a.conversationId, source: "pelanggan", phrase, messageId: a.messageId },
  });
  return { recorded: true };
}
