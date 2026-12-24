import Link from "next/link";
import { PipelineDefinitions } from "@/components/pipeline-definitions";
import { Denied, NotAvailable, PageHeader } from "@/components/ui";
import { requireFull } from "@/lib/page-auth";
import { isFeatureEnabled } from "@/modules/feature-flags";
import { listPipelines } from "@/modules/pipelines";

export const dynamic = "force-dynamic";

export default async function PipelineDefinitionsPage() {
  const ctx = await requireFull();
  if (!(await isFeatureEnabled("labels_pipelines"))) {
    return (<><PageHeader icon="crm" title="Definisi pipeline" sub={<NotAvailable stage={5} />} /><div className="card"><p>Fitur ini <strong>mati</strong> (feature flag <code className="mono">labels_pipelines</code>).</p></div></>);
  }
  if (!ctx.perms.can("pipeline.manage")) return <Denied what="definisi pipeline (perlu izin kelola pipeline di semua channel)" />;
  const defs = await listPipelines(ctx, { includeArchived: true });
  return (
    <>
      <PageHeader icon="crm" title="Definisi pipeline" sub="Pipeline, status berkategori Terbuka/Menang/Gagal, alasan gagal, dan kategori keluhan." actions={<Link className="btn secondary" href="/pipeline">Kembali ke Pipeline</Link>} />
      <PipelineDefinitions defs={defs} />
    </>
  );
}
