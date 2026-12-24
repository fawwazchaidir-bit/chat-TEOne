import { LabelsManager } from "@/components/labels-manager";
import { Denied, NotAvailable, PageHeader } from "@/components/ui";
import { channelsWith } from "@/lib/page-channels";
import { requireFull } from "@/lib/page-auth";
import { isFeatureEnabled } from "@/modules/feature-flags";
import { LITERAL_MATCH_NOTICE, listLabels, listRules, listRuns } from "@/modules/labels";

export const dynamic = "force-dynamic";

export default async function LabelPage() {
  const ctx = await requireFull();
  if (!(await isFeatureEnabled("labels_pipelines"))) {
    return (<><PageHeader icon="tag" title="Label & aturan" sub={<NotAvailable stage={5} />} /><div className="card"><p>Fitur ini <strong>mati</strong> (feature flag <code className="mono">labels_pipelines</code>). Super Admin menyalakannya setelah Tahap 5 siap diuji.</p></div></>);
  }
  const p = ctx.perms;
  if (!["label.view", "label.manage", "label.apply", "labelrule.view", "labelrule.manage", "labelrule.simulate"].some((k) => p.canAny(k))) return <Denied what="label & aturan" />;
  const canViewRules = p.canAny("labelrule.view") || p.canAny("labelrule.manage");
  const channels = await channelsWith(ctx, ["label.view", "label.apply", "labelrule.view", "labelrule.manage", "labelrule.simulate"]);
  const [labels, rules, runs] = await Promise.all([
    listLabels(ctx, { includeArchived: true }),
    canViewRules ? listRules(ctx).then((r) => r.items) : Promise.resolve([]),
    canViewRules ? listRuns(ctx, { limit: 30 }).then((r) => r.items).catch(() => []) : Promise.resolve([]),
  ]);
  return (
    <>
      <PageHeader icon="tag" title="Label & aturan" sub="Label internal untuk chat, aturan otomatis berbasis kata/frasa, simulasi, dan hasil pemrosesan. Label tidak tersinkron ke WhatsApp Business App maupun Halo AI." />
      <LabelsManager
        labels={labels} rules={rules} runs={runs} channels={channels}
        canManageLabels={p.can("label.manage")} canViewRules={canViewRules} canSimulate={p.canAny("labelrule.simulate")}
        canAllChannelRules={p.can("labelrule.manage")} manageRuleChannelIds={channels.filter((c) => p.can("labelrule.manage", c.id)).map((c) => c.id)} notice={LITERAL_MATCH_NOTICE}
      />
    </>
  );
}
