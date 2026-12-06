import { KnowledgeManager } from "@/components/knowledge-manager";
import { Denied, NotAvailable, PageHeader } from "@/components/ui";
import { requireFull } from "@/lib/page-auth";
import { isFeatureEnabled } from "@/modules/feature-flags";
import { listAgentsBrief, listSources } from "@/modules/knowledge";

export const dynamic = "force-dynamic";

export default async function KnowledgePage() {
  const ctx = await requireFull();
  if (!(await isFeatureEnabled("ai_agents"))) {
    return (<><PageHeader icon="book" title="Knowledge" sub={<NotAvailable stage={4} />} /><div className="card"><p>Fitur ini <strong>mati</strong> (feature flag <code className="mono">ai_agents</code>). Super Admin dapat menyalakannya di halaman Kill switch &amp; flag.</p></div></>);
  }
  const canManage = ctx.perms.can("knowledge.manage");
  const canPublish = ctx.perms.can("knowledge.publish");
  if (!canManage && !canPublish) return <Denied what="Knowledge" />;
  const [items, agents] = await Promise.all([listSources(ctx), listAgentsBrief(ctx)]);
  return (
    <>
      <PageHeader icon="book" title="Knowledge" sub="Basis pengetahuan tidak terstruktur (teks, TXT, PDF teks, DOCX). Draft → terbit; akses dua arah per agent." />
      <KnowledgeManager items={JSON.parse(JSON.stringify(items))} agents={agents} canManage={canManage} canPublish={canPublish} />
    </>
  );
}
