import Link from "next/link";
import { PipelineTable } from "@/components/pipeline-table";
import { Denied, NotAvailable, PageHeader } from "@/components/ui";
import { channelsWith } from "@/lib/page-channels";
import { requireFull } from "@/lib/page-auth";
import { isFeatureEnabled } from "@/modules/feature-flags";
import { listAssignableUsers, listPipelines } from "@/modules/pipelines";

export const dynamic = "force-dynamic";

export default async function PipelinePage({ searchParams }: { searchParams: Promise<{ item?: string }> }) {
  const ctx = await requireFull();
  if (!(await isFeatureEnabled("labels_pipelines"))) {
    return (<><PageHeader icon="crm" title="Pipeline" sub={<NotAvailable stage={5} />} /><div className="card"><p>Fitur ini <strong>mati</strong> (feature flag <code className="mono">labels_pipelines</code>). Super Admin menyalakannya setelah Tahap 5 siap diuji.</p></div></>);
  }
  const p = ctx.perms;
  if (!p.canAny("pipeline.view")) return <Denied what="pipeline" />;
  const item = (await searchParams).item;
  const [defs, users, channels] = await Promise.all([listPipelines(ctx, { includeArchived: false }), listAssignableUsers(ctx).then((r) => r.items), channelsWith(ctx, ["pipeline.view"])]);
  return (
    <>
      <PageHeader
        icon="crm" title="Pipeline"
        sub="Data tindak lanjut lead dan komplain. Relasi ke chat memakai ID percakapan; pengguna tanpa izin channel chat tidak melihat isi chat atau identitas pelanggan."
        actions={p.can("pipeline.manage") ? <Link className="btn secondary" href="/pipeline/definisi">Definisi pipeline</Link> : undefined}
      />
      <PipelineTable
        defs={defs.map((d) => ({ id: d.id, name: d.name, kind: d.kind, statuses: d.statuses, failReasons: d.failReasons, complaintCategories: d.complaintCategories }))}
        channels={channels} users={users}
        canCreate={p.canAny("pipeline.create")} canCreateGlobal={p.can("pipeline.create")} createChannelIds={channels.filter((c) => p.can("pipeline.create", c.id)).map((c) => c.id)}
        initialItemId={item && /^[0-9a-f-]{36}$/i.test(item) ? item : undefined}
      />
    </>
  );
}
