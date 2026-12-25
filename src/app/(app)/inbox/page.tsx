import { InboxApp } from "@/components/inbox-app";
import { Badge, Denied, NotAvailable, PageHeader } from "@/components/ui";
import { requireFull } from "@/lib/page-auth";
import { isFeatureEnabled } from "@/modules/feature-flags";
import { getAiHeaderStatus } from "@/modules/inbox";

export const dynamic = "force-dynamic";

export default async function InboxPage() {
  const ctx = await requireFull();
  if (!(await isFeatureEnabled("inbox"))) {
    return (
      <>
        <PageHeader icon="inbox" title="Inbox" sub={<NotAvailable stage={3} />} />
        <div className="card"><p>Inbox <strong>mati</strong> (feature flag <code className="mono">inbox</code>). Super Admin menyalakannya di halaman Kill switch &amp; flag setelah Tahap 3 siap diuji.</p></div>
      </>
    );
  }
  if (!ctx.perms.canAny("chat.view")) return <Denied what="inbox" />;
  const sim = await isFeatureEnabled("ai_simulation");
  const ai = await getAiHeaderStatus(); // ADR-0043: spanduk mengikuti bukti server (flag jawaban AI, agent siap di channel, provider), bukan teks tetap
  return (
    <>
      <PageHeader
        icon="inbox"
        title="Inbox"
        sub={<>Percakapan lintas channel sesuai izin Anda. {sim && <Badge kind="sample">AI SIMULASI menyala — bukan AI sungguhan</Badge>}{" "}
          {ai.flagOn
            ? ai.readyChannels === 0
              ? <Badge kind="na">Jawaban AI menyala, tetapi belum ada agent yang siap di channel mana pun</Badge>
              : !ai.provider.canServe
                ? <Badge kind="warn">Jawaban AI menyala di {ai.readyChannels} channel, tetapi provider AI belum siap</Badge>
                : ai.provider.real
                  ? <Badge kind="ok">Jawaban AI menyala di {ai.readyChannels} channel · provider OpenRouter</Badge>
                  : <Badge kind="sample">Jawaban AI menyala di {ai.readyChannels} channel · provider TIRUAN — bukan AI sungguhan</Badge>
            : !sim && <Badge kind="na">AI belum terhubung (Tahap 4)</Badge>}</>}
      />
      <InboxApp />
    </>
  );
}
