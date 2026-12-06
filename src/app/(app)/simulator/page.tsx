import { SimulatorPanel } from "@/components/simulator-panel";
import { Denied, NotAvailable, PageHeader } from "@/components/ui";
import { requireFull } from "@/lib/page-auth";
import { isFeatureEnabled } from "@/modules/feature-flags";
import { SIM_LABEL, SIM_MAX_CHARS, SIM_MAX_TURNS, getSimulatorQuota, listSimulatable } from "@/modules/ai-simulator";

export const dynamic = "force-dynamic";

export default async function SimulatorPage() {
  const ctx = await requireFull();
  if (!(await isFeatureEnabled("ai_agents"))) {
    return (<><PageHeader icon="flask" title="Simulator AI" sub={<NotAvailable stage={4} />} /><div className="card"><p>Fitur ini <strong>mati</strong> (feature flag <code className="mono">ai_agents</code>). Super Admin dapat menyalakannya di halaman Kill switch &amp; flag.</p></div></>);
  }
  if (!ctx.perms.can("ai.simulator")) return <Denied what="Simulator AI" />;
  const agents = await listSimulatable(ctx);
  const quota = await getSimulatorQuota(ctx);
  return (
    <>
      <PageHeader icon="flask" title="Simulator AI" sub="Coba agent (draft atau terbit) dengan pesan pelanggan contoh. Hasilnya hanya tampil di sini." />
      <SimulatorPanel agents={JSON.parse(JSON.stringify(agents))} label={SIM_LABEL} maxTurns={SIM_MAX_TURNS} maxChars={SIM_MAX_CHARS} quota={JSON.parse(JSON.stringify(quota))} />
    </>
  );
}
