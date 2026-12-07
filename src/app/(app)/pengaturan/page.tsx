import { isNull, sql } from "drizzle-orm";
import { BudgetPanel, OrgSettingsForm } from "@/components/admin-forms";
import { EscalationNotifyForm } from "@/components/escalation-notify";
import { Denied, PageHeader } from "@/components/ui";
import { getDb } from "@/db/client";
import { channels } from "@/db/schema";
import { requireFull } from "@/lib/page-auth";
import { getBudgetStatus, listTrips, TRIP_LABEL, type TripReason } from "@/modules/ai-agents";
import { getOrgSettings } from "@/modules/org-settings/service";

export default async function SettingsPage() {
  const ctx = await requireFull();
  if (!(ctx.user.isSuperAdmin || ctx.perms.can("user.manage") || ctx.perms.can("role.manage"))) return <Denied what="pengaturan organisasi" />;
  const org = await getOrgSettings();
  const [{ n } = { n: 0 }] = await getDb().select({ n: sql<number>`count(*)::int` }).from(channels).where(isNull(channels.archivedAt));
  return (
    <>
      <PageHeader icon="building" title="Pengaturan organisasi" sub="Jumlah channel maksimal adalah pengaturan organisasi (bawaan 5), bukan konstanta di kode." />
      <OrgSettingsForm maxChannels={org.maxChannels} timezone={org.timezone} aiReplyLimitPerHour={org.aiReplyLimitPerHour} activeChannels={n} canEdit={ctx.user.isSuperAdmin} />
      <EscalationNotifyForm channels={(await getDb().select({ id: channels.id, name: channels.name }).from(channels).where(isNull(channels.archivedAt)).orderBy(channels.name))} channelId={org.escalationNotifyChannelId} template={org.escalationNotifyTemplate} language={org.escalationNotifyLanguage} reasons={org.escalationNotifyReasons} canEdit={ctx.user.isSuperAdmin} />
      {ctx.user.isSuperAdmin && <BudgetPanel status={await getBudgetStatus(ctx)} canEdit trips={(await listTrips(ctx)).map((t) => ({ id: t.id, createdAt: t.createdAt.toISOString(), reasonLabel: TRIP_LABEL[t.reason as TripReason], spentUsd: t.spentUsd, limitUsd: t.limitUsd, unknownRuns: t.unknownRuns, escalated: t.escalatedConversations, acknowledged: !!t.acknowledgedAt, resolved: !!t.resolvedAt, resolveNote: t.resolveNote }))} />}
      <div className="card small muted">
        <strong>Belum tersedia:</strong> pengaturan jam kerja/jam kirim (Tahap 6), retensi data (D-18 staging sudah diputuskan; pengaturannya di UI belum ada), dan integrasi Meta (Tahap 2).
      </div>
    </>
  );
}
