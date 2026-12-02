/**
 * Notifikasi eskalasi ke anggota tim tujuan (D-42; ADR-0025). WhatsApp Cloud API resmi, PESAN TEMPLATE ke nomor staf terdaftar per tim.
 * Wajib minimal untuk `lead_b2b` dan `keluhan` (dapat ditambah di pengaturan). Isi = alasan + nama tim + referensi pendek percakapan; TIDAK memuat nama/nomor pelanggan
 * maupun isi chat. Non-production: hanya ke daftar penerima uji (`recipientAllowed`). Setiap penerima: klaim atomik `belum → diproses`, pemeriksaan ulang sebelum kirim
 * (kontrak #6: AI masih Off 'eskalasi' pada versi yang dicatat, belum ada balasan admin; kill switch), satu panggilan tanpa percobaan ulang buta (kontrak #5).
 * Notifikasi wajib yang TIDAK dapat dikirim (belum dikonfigurasi, tanpa penerima, dilewati, gagal) menjadi peringatan Super Admin — tidak pernah diam.
 */
import { and, eq, sql } from "drizzle-orm";
import { aiEscalationNotifications, aiEscalations, conversations, messages, orgSettings, teamNotifyContacts, teams } from "@/db/schema";
import { getDb } from "@/db/client";
import { safeErrorLabel } from "@/lib/safe-error";
import { writeAudit } from "@/modules/audit";
import { REASON_LABEL, type EscalationReason } from "@/modules/ai-agents";
import { checkAutomation } from "@/modules/kill-switch";
import { classifyFailure, maskIdentity, recipientAllowed } from "@/modules/conversations-messages";
import { acquireSendSlot, buildStaffTemplate, getConnectionRow, getMetaConfig, postMessage } from "@/modules/whatsapp-adapter";
import { AI_ACTOR } from "./job-util";

export type NotifyOutcome = { required: boolean; sent: number; failed: number; skipped: number; warning?: string };
type Settings = typeof orgSettings.$inferSelect;

/** Referensi pendek percakapan untuk staf (8 karakter awal ID; bukan data pelanggan). */
export const shortRef = (conversationId: string) => conversationId.replace(/-/g, "").slice(0, 8).toUpperCase();

/** Parameter badan template (urut {{1}} {{2}} {{3}}): alasan, tim, referensi. TANPA data/isi pelanggan. */
export function notifyParams(reason: string, teamName: string, conversationId: string): string[] {
  const label = (REASON_LABEL as Record<string, string>)[reason] ?? reason;
  return [label, teamName, shortRef(conversationId)];
}

async function warn(escId: string, conversationId: string, reason: string): Promise<void> {
  const db = getDb();
  const ins = await db.insert(aiEscalationNotifications).values({ escalationId: escId, contactId: null, status: "dilewati", skipReason: reason }).onConflictDoNothing().returning({ id: aiEscalationNotifications.id });
  if (ins.length) await writeAudit(db, { ...AI_ACTOR, action: "ai_escalation.notify_warning", objectType: "conversation", objectId: conversationId, result: "failure", metadata: { escalationId: escId, reason, warning: "notifikasi eskalasi wajib tidak dapat dikirim" } });
}

export async function notifyTeamOfEscalation(escId: string): Promise<NotifyOutcome> {
  const db = getDb();
  const [esc] = await db.select().from(aiEscalations).where(eq(aiEscalations.id, escId));
  const none: NotifyOutcome = { required: false, sent: 0, failed: 0, skipped: 0 };
  if (!esc || esc.kind !== "eskalasi" || !esc.routed || !esc.teamId) return none;
  const [s] = await db.select().from(orgSettings).where(eq(orgSettings.id, 1)) as [Settings | undefined];
  if (!s || !s.escalationNotifyReasons.includes(esc.reason)) return none;
  const out: NotifyOutcome = { required: true, sent: 0, failed: 0, skipped: 0 };

  const [team] = await db.select({ name: teams.name }).from(teams).where(eq(teams.id, esc.teamId));
  const contacts = await db.select().from(teamNotifyContacts).where(and(eq(teamNotifyContacts.teamId, esc.teamId), eq(teamNotifyContacts.active, true))).orderBy(teamNotifyContacts.createdAt, teamNotifyContacts.id);
  if (!s.escalationNotifyChannelId || !s.escalationNotifyTemplate) { await warn(esc.id, esc.conversationId, "notifikasi_belum_dikonfigurasi"); return { ...out, skipped: 1, warning: "notifikasi_belum_dikonfigurasi" }; }
  if (contacts.length === 0) { await warn(esc.id, esc.conversationId, "tim_tanpa_penerima_notifikasi"); return { ...out, skipped: 1, warning: "tim_tanpa_penerima_notifikasi" }; }

  for (const c of contacts) {
    const ins = await db.insert(aiEscalationNotifications).values({ escalationId: esc.id, contactId: c.id }).onConflictDoNothing().returning({ id: aiEscalationNotifications.id });
    if (ins.length === 0) continue; // sudah ditangani (pemicu ganda) — tidak ada pengiriman kedua
    const r = await sendOne(ins[0]!.id, esc, c, { channelId: s.escalationNotifyChannelId, template: s.escalationNotifyTemplate, language: s.escalationNotifyLanguage, teamName: team?.name ?? "" });
    if (r === "terkirim" || r === "belum_pasti") out.sent++; else if (r === "gagal") out.failed++; else out.skipped++;
  }
  return out;
}

async function finish(notifId: string, patch: { status: "terkirim" | "gagal" | "belum_pasti" | "dilewati"; skipReason?: string; providerMessageId?: string; errorCategory?: string }) {
  await getDb().update(aiEscalationNotifications).set({ status: patch.status, skipReason: patch.skipReason ?? null, providerMessageId: patch.providerMessageId ?? null, errorCategory: patch.errorCategory ?? null, updatedAt: new Date() })
    .where(and(eq(aiEscalationNotifications.id, notifId), eq(aiEscalationNotifications.status, "diproses")));
}

async function sendOne(notifId: string, esc: typeof aiEscalations.$inferSelect, c: typeof teamNotifyContacts.$inferSelect, o: { channelId: string; template: string; language: string; teamName: string }): Promise<"terkirim" | "gagal" | "belum_pasti" | "dilewati"> {
  const db = getDb();
  const claimed = await db.update(aiEscalationNotifications).set({ status: "diproses", updatedAt: new Date() }).where(and(eq(aiEscalationNotifications.id, notifId), eq(aiEscalationNotifications.status, "belum"))).returning({ id: aiEscalationNotifications.id });
  if (claimed.length === 0) return "dilewati";
  const skip = async (reason: string) => {
    await finish(notifId, { status: "dilewati", skipReason: reason.slice(0, 120) });
    await writeAudit(db, { ...AI_ACTOR, action: "ai_escalation.notify_skipped", objectType: "conversation", objectId: esc.conversationId, result: "denied", metadata: { escalationId: esc.id, reason, to: maskIdentity(c.identityValue) } });
    return "dilewati" as const;
  };
  try {
    // Pemeriksaan ulang (kontrak #6): percakapan masih menunggu manusia pada versi yang dicatat dan belum ada balasan admin/HP.
    const [conv] = await db.select().from(conversations).where(eq(conversations.id, esc.conversationId));
    if (!conv || conv.aiStatus !== "off" || conv.aiOffReason !== "eskalasi" || conv.aiVersion !== esc.aiVersionAfter) return await skip("admin_sudah_menangani");
    const [adm] = await db.select({ id: messages.id }).from(messages).where(and(eq(messages.conversationId, conv.id), eq(messages.direction, "keluar"), sql`${messages.source} IN ('te_one','whatsapp_business_app')`, sql`${messages.receivedAt} >= ${esc.createdAt}`)).limit(1);
    if (adm) return await skip("admin_sudah_menangani");
    const ks = await checkAutomation({ channelId: conv.channelId, feature: "ai_reply", chatId: conv.id });
    if (ks.blocked) return await skip(`kill_switch:${ks.by}`);
    const conn = await getConnectionRow(o.channelId);
    if (!conn) return await skip("koneksi_notifikasi_belum_dikonfigurasi");
    if (!getMetaConfig().accessToken) return await skip("meta_belum_dikonfigurasi");
    if (!(await recipientAllowed(db, conn, c.identityValue))) return await skip("penerima_di_luar_daftar_uji"); // non-production: hanya penerima uji (AGENTS §3.6)
    if (!(await acquireSendSlot(conn.phoneNumberId, conn.rateLimitPerSec))) { await finish(notifId, { status: "gagal", errorCategory: "rate_limit" }); return "gagal"; }
    // Pemeriksaan TERAKHIR tepat sebelum Meta dipanggil (kontrak #6/#7).
    if ((await checkAutomation({ channelId: conv.channelId, feature: "ai_reply", chatId: conv.id })).blocked) return await skip("kill_switch");
    const r = await postMessage(conn.phoneNumberId, buildStaffTemplate({ to: c.identityValue, name: o.template, language: o.language, bodyParams: notifyParams(esc.reason, o.teamName, esc.conversationId), opaque: `ntf-${notifId}` }));
    let status: "terkirim" | "gagal" | "belum_pasti"; let wamid: string | undefined; let cat: string | undefined;
    if (r.ok) { wamid = r.data?.messages?.[0]?.id; status = wamid ? "terkirim" : "belum_pasti"; cat = wamid ? undefined : "respons_tidak_dikenal"; }
    else { const f = classifyFailure(r); status = f.uncertain ? "belum_pasti" : "gagal"; cat = f.category; }
    await finish(notifId, { status, providerMessageId: wamid, errorCategory: cat });
    await writeAudit(db, { ...AI_ACTOR, action: "ai_escalation.notified", objectType: "conversation", objectId: esc.conversationId, result: status === "terkirim" ? "success" : "failure", metadata: { escalationId: esc.id, notificationId: notifId, status, category: cat ?? null, to: maskIdentity(c.identityValue), template: o.template } });
    return status;
  } catch (e) {
    await finish(notifId, { status: "gagal", errorCategory: `galat:${safeErrorLabel(e)}`.slice(0, 80) }).catch(() => undefined);
    return "gagal";
  }
}

export type { EscalationReason };
