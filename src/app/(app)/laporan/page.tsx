import { ReportView } from "@/components/report-view";
import { Denied, NotAvailable, PageHeader } from "@/components/ui";
import { channelsWith } from "@/lib/page-channels";
import { requireFull } from "@/lib/page-auth";
import { isFeatureEnabled } from "@/modules/feature-flags";
import { defaultPeriod } from "@/modules/reports";

export const dynamic = "force-dynamic";

export default async function ReportPage() {
  const ctx = await requireFull();
  if (!(await isFeatureEnabled("labels_pipelines"))) {
    return (<><PageHeader icon="chart" title="Laporan" sub={<NotAvailable stage={5} />} /><div className="card"><p>Fitur ini <strong>mati</strong> (feature flag <code className="mono">labels_pipelines</code>). Super Admin menyalakannya setelah Tahap 5 siap diuji.</p></div></>);
  }
  const p = ctx.perms;
  if (!p.canAny("report.view")) return <Denied what="laporan" />;
  const [channels, period] = await Promise.all([channelsWith(ctx, ["report.view"]), defaultPeriod()]);
  const exportDatasets = [["pipeline", "pipeline.view"], ["percakapan", "chat.view"], ["ringkasan", "report.view"]].filter(([, need]) => p.canAny("data.export") && p.canAny(need as string)).map(([d]) => d as string);
  return (
    <>
      <PageHeader icon="chart" title="Laporan" sub="Angka dihitung dari data nyata dan mengikuti izin channel Anda. Definisi setiap metrik ada di bagian bawah laporan." />
      <ReportView channels={channels} from={period.from} to={period.to} exportDatasets={exportDatasets} />
    </>
  );
}
