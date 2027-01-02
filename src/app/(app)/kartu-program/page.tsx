import { ProgramCardsManager } from "@/components/program-cards-manager";
import { Denied, NotAvailable, PageHeader } from "@/components/ui";
import { requireFull } from "@/lib/page-auth";
import { isFeatureEnabled } from "@/modules/feature-flags";
import { listAgentsForCards, listCards } from "@/modules/program-cards";

export const dynamic = "force-dynamic";

export default async function KartuProgramPage() {
  const ctx = await requireFull();
  if (!(await isFeatureEnabled("ai_agents"))) {
    return (<><PageHeader icon="card" title="Kartu Program" sub={<NotAvailable stage={4} />} /><div className="card"><p>Fitur ini <strong>mati</strong> (feature flag <code className="mono">ai_agents</code>). Super Admin dapat menyalakannya di halaman Kill switch &amp; flag.</p></div></>);
  }
  const aiAnswersOn = await isFeatureEnabled("ai_answers"); // banner mengikuti flag (ADR-0052); hanya dihitung bila halaman dirender. Server tetap penjaga: kill switch, penempatan agent, dan status AI per chat tidak dibaca di sini.
  const canManage = ctx.perms.can("programcard.manage");
  const canPublish = ctx.perms.can("programcard.publish");
  if (!canManage && !canPublish) return <Denied what="Kartu Program" />;
  const [items, agents] = await Promise.all([listCards(ctx), listAgentsForCards(ctx)]); // agents: SEMUA agent (termasuk nonaktif) untuk kontrol izin di detail kartu
  return (
    <>
      <PageHeader icon="card" title="Kartu Program" sub="Fakta, syarat, dan alur per program. Draft → terbit; hanya versi terbit dari kartu Aktif yang dapat dipakai AI. Harga, jadwal, dan link ada di Jadwal Aktif." />
      <ProgramCardsManager items={JSON.parse(JSON.stringify(items))} agents={agents} canManage={canManage} canPublish={canPublish} aiAnswersOn={aiAnswersOn} />
    </>
  );
}
