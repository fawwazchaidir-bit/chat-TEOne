import { and, eq, isNull, sql } from "drizzle-orm";
import Link from "next/link";
import { getDb } from "@/db/client";
import { channels, users } from "@/db/schema";
import { Badge, NotAvailable, PageHeader } from "@/components/ui";
import { getEnv } from "@/lib/env";
import { requireFull } from "@/lib/page-auth";
import { FEATURE_FLAGS, isFeatureEnabled } from "@/modules/feature-flags";
import { CURRENT_STAGE, dashboardSubtitle, EVIDENCE_LABEL, FLAGS_WITHOUT_ROW, GATE_DECISIONS, MODULE_STATUS, type EvidenceStatus } from "@/modules/feature-flags/module-status";
import { getOrgSettings } from "@/modules/org-settings/service";

const EVIDENCE_KIND: Record<EvidenceStatus, "ok" | "warn" | "na"> = { nyata: "ok", nyata_sebagian: "ok", simulasi: "warn", dibuat: "warn", belum: "na" };

function gateLabel(stage: number) {
  const g = GATE_DECISIONS.find((x) => x.gate === stage);
  if (!g?.decision) return stage <= CURRENT_STAGE ? `Gate ${stage}: belum diputuskan` : `Gate ${stage}: —`;
  return `Gate ${stage}: ${g.decision} (${g.date})`;
}

export default async function Dashboard() {
  const ctx = await requireFull();
  const org = await getOrgSettings();
  const db = getDb();
  const visibleChannels = ctx.perms.canAny("channel.view") ? (await db.select({ id: channels.id }).from(channels).where(isNull(channels.archivedAt))).filter((c) => ctx.perms.can("channel.view", c.id)).length : null;
  const userCount = ctx.perms.can("user.manage") ? (await db.select({ n: sql<number>`count(*)::int` }).from(users).where(eq(users.status, "active")))[0]?.n ?? 0 : null;
  const activeAll = (await db.select({ n: sql<number>`count(*)::int` }).from(channels).where(and(isNull(channels.archivedAt))))[0]?.n ?? 0;
  const env = getEnv().APP_ENV;
  // Flag dibaca saat halaman dibuka (fail-closed: galat DB → dianggap mati), jadi Beranda tidak basi saat flag dinyalakan/dimatikan.
  const userFlags = FEATURE_FLAGS.filter((f) => !FLAGS_WITHOUT_ROW.includes(f.key));
  const flagOn = new Map(await Promise.all(userFlags.map(async (f) => [f.key, await isFeatureEnabled(f.key)] as const)));
  const flagsOnCount = [...flagOn.values()].filter(Boolean).length;
  return (
    <>
      <PageHeader icon="home" title={`Halo, ${ctx.user.name}`} sub={dashboardSubtitle(flagsOnCount, userFlags.length)} />
      <div className="grid">
        {visibleChannels !== null && (
          <div className="card"><div className="muted small">Channel yang dapat Anda lihat</div><div className="stat">{visibleChannels}</div>
            {ctx.user.isSuperAdmin && <div className="small muted">Slot aktif organisasi: {activeAll} / {org.maxChannels}</div>}</div>
        )}
        {userCount !== null && <div className="card"><div className="muted small">Pengguna aktif</div><div className="stat">{userCount}</div></div>}
        <div className="card"><div className="muted small">Lingkungan</div><div className="stat" style={{ fontSize: "1.3rem" }}>{env}</div><div className="small muted">Zona waktu bisnis: {org.timezone}</div></div>
        <div className="card"><div className="muted small">Keamanan akun Anda</div>
          <div>2FA: {ctx.user.totpEnabled ? <Badge kind="ok">Aktif</Badge> : <Badge kind="warn">Belum aktif</Badge>}</div>
          {!ctx.user.totpEnabled && <div className="small"><Link href="/login/2fa-setup">Aktifkan sekarang</Link></div>}</div>
      </div>

      <h2>Status modul</h2>
      <p className="small muted">
        Status bukti memakai istilah AGENTS.md §4 dan bersumber dari <code>docs/gates/</code> serta <code>docs/reports/</code>.
        Kolom flag dibaca langsung dari lingkungan ini; flag menyala tidak berarti modul sudah lulus gate.
      </p>
      <div className="card tablewrap">
        <table>
          <thead><tr><th>Modul</th><th>Status bukti</th><th>Gate</th><th>Flag di lingkungan ini</th><th>Keterangan</th></tr></thead>
          <tbody>
            {MODULE_STATUS.map((m) => {
              const on = m.flag ? flagOn.get(m.flag) ?? false : null;
              return (
                <tr key={m.module}>
                  <td>{m.module}<div className="small muted">Tahap {m.stage}</div></td>
                  <td>{m.status === "belum" || m.stage > CURRENT_STAGE ? <NotAvailable stage={m.stage} /> : <Badge kind={EVIDENCE_KIND[m.status]}>{EVIDENCE_LABEL[m.status]}</Badge>}</td>
                  <td className="small">{gateLabel(m.stage)}</td>
                  <td>{on === null ? <span className="small muted">Fondasi (tanpa flag)</span> : on ? <Badge kind="warn">Menyala</Badge> : <Badge kind="na">Mati</Badge>}
                    {m.flag && <div className="small muted"><code>{m.flag}</code></div>}</td>
                  <td className="small muted">{m.note}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
