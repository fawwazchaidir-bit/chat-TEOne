"use client";
/**
 * Kerangka aplikasi (ADR-0031): icon rail modul · sidebar kontekstual · konten.
 * Daftar menu DIHITUNG DI SERVER dari izin pengguna (layout); komponen ini hanya menampilkan dan menandai menu aktif.
 * Menyembunyikan menu bukan penjaga — setiap halaman/API tetap memeriksa izin di server.
 */
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { LogoutButton } from "./auth-forms";
import { Avatar, Icon, avatarClass, initials } from "./icons";
import { NotAvailable } from "./ui";

export type ShellItem = { href: string; label: string; icon: string; stage?: number };
export type ShellGroup = { title?: string; items: ShellItem[] };
export type ShellModule = { key: string; label: string; title: string; icon: string; href: string; groups: ShellGroup[]; bottom?: boolean };
export type ShellUser = { name: string; email: string; isSuperAdmin: boolean; totpEnabled: boolean };

const isFuture = (i: ShellItem) => i.stage !== undefined;
const matches = (path: string, href: string) => path === href || path.startsWith(`${href}/`);

function activeModule(path: string, modules: ShellModule[]): ShellModule | undefined {
  // Beranda menampilkan pintasan ke semua modul; menu aktif dicari dulu di modul lain agar rail menyorot modul pemilik halaman.
  const own = modules.filter((m) => m.key !== "beranda");
  return own.find((m) => m.groups.some((g) => g.items.some((i) => matches(path, i.href)))) ?? modules.find((m) => m.key === "beranda");
}

export function AppShell({ modules, user, children }: { modules: ShellModule[]; user: ShellUser; children: ReactNode }) {
  const path = usePathname() ?? "/";
  const current = activeModule(path, modules);
  const onInbox = matches(path, "/inbox");
  // Inbox memiliki navigasi sendiri (daftar inbox/channel/tim) yang berperan sebagai sidebar; sidebar modul diciutkan di sana.
  const [pref, setPref] = useState<boolean | null>(null);
  useEffect(() => { setPref(null); }, [onInbox]);
  const collapsed = pref ?? onInbox;
  const top = modules.filter((m) => !m.bottom);
  const bottom = modules.filter((m) => m.bottom);

  return (
    <div className="shell">
      <nav className="rail" aria-label="Modul">
        <Link href="/dashboard" className="logo" aria-label="TE One — Beranda" title="TE One">TE</Link>
        {top.map((m) => <RailLink key={m.key} m={m} on={current?.key === m.key} />)}
        <button type="button" className="iconbtn" onClick={() => setPref(!collapsed)} aria-pressed={!collapsed} title={collapsed ? "Tampilkan sidebar" : "Ciutkan sidebar"} aria-label={collapsed ? "Tampilkan sidebar" : "Ciutkan sidebar"}><Icon name="panel" /></button>
        <div className="spacer" />
        {bottom.map((m) => <RailLink key={m.key} m={m} on={current?.key === m.key} />)}
        <UserMenu user={user} />
      </nav>
      <aside className={`side${collapsed ? " collapsed" : ""}`} aria-label="Menu modul" aria-hidden={collapsed || undefined}>
        {!collapsed && current && (
          <>
            <div className="side-head"><div className="title"><Icon name={current.icon} />{current.title}</div></div>
            <nav className="nav" aria-label="Navigasi utama">
              {current.groups.map((g, gi) => (
                <div key={g.title ?? gi} style={{ display: "contents" }}>
                  {g.title && <div className="sec">{g.title}</div>}
                  {g.items.map((i) => isFuture(i) ? (
                    <Link key={i.href} href={i.href} className={`disabled-module${matches(path, i.href) ? " on" : ""}`}><span className="lbl">{i.label}</span> <NotAvailable stage={i.stage} /></Link>
                  ) : (
                    <Link key={i.href} href={i.href} className={matches(path, i.href) ? "on" : undefined} aria-current={matches(path, i.href) ? "page" : undefined}><Icon name={i.icon} />{i.label}</Link>
                  ))}
                </div>
              ))}
            </nav>
            <div className="who">
              <div className="id">
                <Avatar name={user.name} size="sm" />
                <div><strong>{user.name}</strong>{user.isSuperAdmin && <> <span className="badge">Super Admin</span></>}<div className="muted small email">{user.email}</div></div>
              </div>
              <div className="acts small">
                <Link href="/login/ganti-sandi">Ubah kata sandi</Link>
                {!user.totpEnabled && <><span className="muted">·</span><Link href="/login/2fa-setup">Aktifkan 2FA</Link></>}
              </div>
              <div className="acts"><LogoutButton /></div>
            </div>
          </>
        )}
      </aside>
      <main className="main">{children}</main>
    </div>
  );
}

function RailLink({ m, on }: { m: ShellModule; on: boolean }) {
  return (
    <Link href={m.href} className={`rail-item${on ? " on" : ""}`} aria-current={on ? "true" : undefined} title={m.title}>
      <Icon name={m.icon} /><span>{m.label}</span>
    </Link>
  );
}

function UserMenu({ user }: { user: ShellUser }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDoc); document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDoc); document.removeEventListener("keydown", onKey); };
  }, [open]);
  return (
    <div className="me" ref={ref}>
      <button type="button" className={`avatar ${avatarClass(user.name)}`} onClick={() => setOpen(!open)} aria-expanded={open} aria-haspopup="dialog" aria-label={`Akun: ${user.name}`} title={user.name}>
        {initials(user.name)}
      </button>
      <span className="online-dot" aria-hidden="true" />
      {open && (
        <div className="popover" role="dialog" aria-label="Menu akun">
          <div style={{ display: "flex", gap: ".6rem", alignItems: "center" }}>
            <Avatar name={user.name} size="lg" />
            <div style={{ minWidth: 0 }}><strong>{user.name}</strong><div className="muted small" style={{ wordBreak: "break-all" }}>{user.email}</div></div>
          </div>
          {user.isSuperAdmin && <div style={{ marginTop: ".4rem" }}><span className="badge">Super Admin</span></div>}
          <div className="row-links small">
            <Link href="/login/ganti-sandi" onClick={() => setOpen(false)}>Ubah kata sandi</Link>
            {!user.totpEnabled && <Link href="/login/2fa-setup" onClick={() => setOpen(false)}>Aktifkan 2FA</Link>}
          </div>
          <LogoutButton />
        </div>
      )}
    </div>
  );
}
