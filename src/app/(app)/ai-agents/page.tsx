import { AiAgentsManager } from "@/components/ai-agents-manager";
import { Denied, NotAvailable, PageHeader } from "@/components/ui";
import { getEnv } from "@/lib/env";
import { requireFull } from "@/lib/page-auth";
import { getOptions, listAgents } from "@/modules/ai-agents";
import { isFeatureEnabled } from "@/modules/feature-flags";

export const dynamic = "force-dynamic";

export default async function AiAgentsPage() {
  const ctx = await requireFull();
  if (!(await isFeatureEnabled("ai_agents"))) {
    return (<><PageHeader icon="bot" title="AI Agents" sub={<NotAvailable stage={4} />} /><div className="card"><p>Fitur ini <strong>mati</strong> (feature flag <code className="mono">ai_agents</code>). Super Admin dapat menyalakannya di halaman Kill switch &amp; flag.</p></div></>);
  }
  const aiAnswersOn = await isFeatureEnabled("ai_answers"); // banner mengikuti flag (ADR-0052); hanya dihitung bila halaman dirender. Server tetap penjaga: kill switch, penempatan agent, dan status AI per chat tidak dibaca di sini.
  const p = ctx.perms;
  const canView = p.can("agent.view") || p.can("agent.manage") || p.can("agent.publish");
  const canManage = p.can("agent.manage");
  const canPublish = p.can("agent.publish");
  const options = await getOptions(ctx).catch(() => null);
  if (!canView && !options?.channels.length) return <Denied what="AI Agents" />;
  const items = canView ? await listAgents(ctx) : [];
  return (
    <>
      <PageHeader icon="bot" title="AI Agents" sub="Agent (nama = data), versi draft → terbit, sumber yang dipilih, dan penempatan per channel." />
      <AiAgentsManager items={JSON.parse(JSON.stringify(items))} options={JSON.parse(JSON.stringify(options ?? { channels: [], placeableAgents: [], teams: [], cards: [], knowledge: [] }))} canView={canView} canManage={canManage} canPublish={canPublish} isProduction={getEnv().APP_ENV === "production"} aiAnswersOn={aiAnswersOn} />
    </>
  );
}
