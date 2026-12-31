import { JadwalAktifManager } from "@/components/jadwal-aktif-manager";
import { Denied, NotAvailable, PageHeader } from "@/components/ui";
import { requireFull } from "@/lib/page-auth";
import { isFeatureEnabled } from "@/modules/feature-flags";
import { JADWAL_HEADER, listBatches } from "@/modules/program-cards";

export const dynamic = "force-dynamic";

export default async function JadwalAktifPage() {
  const ctx = await requireFull();
  if (!(await isFeatureEnabled("ai_agents"))) {
    return (<><PageHeader icon="calendar" title="Jadwal Aktif" sub={<NotAvailable stage={4} />} /><div className="card"><p>Fitur ini <strong>mati</strong> (feature flag <code className="mono">ai_agents</code>). Super Admin dapat menyalakannya di halaman Kill switch &amp; flag.</p></div></>);
  }
  const aiAnswersOn = await isFeatureEnabled("ai_answers"); // banner mengikuti flag (ADR-0052); hanya dihitung bila halaman dirender. Server tetap penjaga: kill switch, penempatan agent, dan status AI per chat tidak dibaca di sini.
  const canManage = ctx.perms.can("programcard.manage");
  const canPublish = ctx.perms.can("programcard.publish");
  if (!canManage && !canPublish) return <Denied what="Jadwal Aktif" />;
  const items = await listBatches(ctx);
  return (
    <>
      <PageHeader icon="calendar" title="Jadwal Aktif" sub="Sumber tunggal tanggal, cut-off, harga, DP, dan link per batch (D-25). Status efektif dihitung sistem, bukan model." />
      <JadwalAktifManager items={items} header={JADWAL_HEADER} canManage={canManage} canPublish={canPublish} aiAnswersOn={aiAnswersOn} />
    </>
  );
}
