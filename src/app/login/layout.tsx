import type { ReactNode } from "react";

export default function LoginLayout({ children }: { children: ReactNode }) {
  return (
    <main className="center">
      <div className="authbox">
        <div className="auth-brand">
          <span className="logo" aria-hidden="true">TE</span>
          <div className="brand">
            TE One
            <small>Enterprise Customer Relationship Management Platform · Trilogika Edutama</small>
          </div>
        </div>
        <div className="card">{children}</div>
      </div>
    </main>
  );
}
