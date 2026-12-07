import type { ReactNode } from "react";
import { getEnv } from "@/lib/env";
import { Icon } from "./icons";

export function EnvBanner() {
  const env = getEnv().APP_ENV;
  if (env === "production") return null;
  return <div className={`env-banner env-${env}`} role="status">LINGKUNGAN {env === "test" ? "UJI" : env.toUpperCase()} — BUKAN PRODUCTION</div>;
}

export function Badge({ kind, dot, children }: { kind?: "ok" | "warn" | "bad" | "sample" | "na"; dot?: boolean; children: ReactNode }) {
  return <span className={`badge ${kind ?? ""}${dot ? " dot" : ""}`}>{children}</span>;
}
export const SampleBadge = () => <Badge kind="sample">CONTOH</Badge>;
export const NotAvailable = ({ stage }: { stage?: number }) => <Badge kind="na">Belum tersedia{stage ? ` · Tahap ${stage}` : ""}</Badge>;

export function PageHeader({ title, sub, actions, icon }: { title: string; sub?: ReactNode; actions?: ReactNode; icon?: string }) {
  return (
    <div className="pagehead">
      <div className="t">
        {icon && <span className="glyph"><Icon name={icon} /></span>}
        <div style={{ minWidth: 0 }}><h1>{title}</h1>{sub && <div className="sub">{sub}</div>}</div>
      </div>
      {actions && <div className="acts">{actions}</div>}
    </div>
  );
}

export function Denied({ what = "halaman ini" }: { what?: string }) {
  return (
    <div className="card" role="alert">
      <h1>Akses ditolak</h1>
      <p className="muted">Anda tidak memiliki izin untuk membuka {what}. Hubungi Super Admin bila ini keliru.</p>
    </div>
  );
}

export const fmtDate = (d: Date | string | null | undefined, tz = "Asia/Jakarta") =>
  d ? new Date(d).toLocaleString("id-ID", { timeZone: tz, dateStyle: "medium", timeStyle: "short" }) : "—";
