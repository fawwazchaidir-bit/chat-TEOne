import Link from "next/link";
import type { ReactNode } from "react";
import { CsrfProvider } from "@/components/client";
import { LogoutButton } from "@/components/auth-forms";
import { NotAvailable } from "@/components/ui";
import { requireFull } from "@/lib/page-auth";
import { countFailedEscalations, countUnnotifiedEscalations, getOpenTrip, TRIP_LABEL, type TripReason } from "@/modules/ai-agents";
import { isFeatureEnabled } from "@/modules/feature-flags";

const FUTURE = [
  { slug: "ai-agent", label: "AI Agent", stage: 4 },
  { slug: "kartu-program", label: "Kartu Program & Knowledge", stage: 4 },
  { slug: "label-pipeline", label: "Label & Pipeline", stage: 5 },
  { slug: "template-followup", label: "Template & Follow-up", stage: 6 },
  { slug: "laporan", label: "Laporan", stage: 5 },
];

export default async function AppLayout({ children }: { children: ReactNode }) {
  const ctx = await requireFull();
  const p = ctx.perms;
  const openTrip = ctx.user.isSuperAdmin ? await getOpenTrip() : null; // notifikasi Super Admin: batas biaya AI tercapai (butir 8)
  const unnotified = ctx.user.isSuperAdmin ? await countUnnotifiedEscalations() : 0; // D-42: eskalasi lead/keluhan yang stafnya belum diberi tahu
  const failedEscalations = ctx.user.isSuperAdmin ? await countFailedEscalations() : 0; // butir 12: eskalasi AI gagal dirutekan = 0 pesan ke pelanggan, perlu tindakan manusia
  const inboxOn = await isFeatureEnabled("inbox");
  const cardsOn = await isFeatureEnabled("ai_agents"); // Tahap 4: Kartu Program & Jadwal Aktif (modul lain Tahap 4 tetap "belum tersedia")
  const seeCards = cardsOn && (p.can("programcard.manage") || p.can("programcard.publish"));
  const seeKnowledge = cardsOn && (p.can("knowledge.manage") || p.can("knowledge.publish"));
  const seeAgents = cardsOn && (p.can("agent.view") || p.can("agent.manage") || p.can("agent.publish") || p.canAny("agent.place"));
  const seeSimulator = cardsOn && p.can("ai.simulator");
  const admin: [string, string, boolean][] = [
    ["/pengguna", "Pengguna", p.can("user.manage")],
    ["/peran", "Peran & izin", p.can("role.manage") || p.can("user.manage")],
    ["/tim", "Tim", p.can("team.manage")],
    ["/channel", "Channel", p.canAny("channel.view")],
    ["/balasan-cepat", "Balasan cepat", inboxOn && p.canAny("quickreply.manage")],
    ["/kartu-program", "Kartu Program", seeCards],
    ["/jadwal-aktif", "Jadwal Aktif", seeCards],
    ["/knowledge", "Knowledge", seeKnowledge],
    ["/ai-agents", "AI Agents", seeAgents],
    ["/simulator", "Simulator AI", seeSimulator],
    ["/audit", "Audit log", p.can("audit.view")],
    ["/integrasi", "Alat uji integrasi", p.canAny("integration.test")],
    ["/pengaturan", "Pengaturan organisasi", ctx.user.isSuperAdmin || p.can("user.manage") || p.can("role.manage")],
    ["/kill-switch", "Kill switch & flag", p.can("killswitch.manage")],
  ];
  return (
    <CsrfProvider token={ctx.csrfToken}>
      <div className="shell">
        <aside className="side">
          <div className="brand">TE One<small>Enterprise Customer Relationship Management Platform</small></div>
          <nav className="nav" aria-label="Navigasi utama">
            <Link href="/dashboard">Dashboard</Link>
            {inboxOn && p.canAny("chat.view")
              ? <Link href="/inbox">Inbox</Link>
              : !inboxOn && <Link href="/belum-tersedia/inbox" className="disabled-module">Inbox <NotAvailable stage={3} /></Link>}
            <div className="sec">Administrasi</div>
            {admin.filter(([, , show]) => show).map(([href, label]) => <Link key={href} href={href}>{label}</Link>)}
            <div className="sec">Modul tahap berikutnya</div>
            {/* Saat flag ai_agents menyala, Kartu Program, Jadwal Aktif, Knowledge, dan AI Agents ada di menu Administrasi; entri "AI Agent" dan "Kartu Program & Knowledge" tidak lagi ditampilkan. */}
            {FUTURE.filter((m) => !(cardsOn && (m.slug === "kartu-program" || m.slug === "ai-agent"))).map((m) => (
              <Link key={m.slug} href={`/belum-tersedia/${m.slug}`} className="disabled-module">{m.label} <NotAvailable stage={m.stage} /></Link>
            ))}
          </nav>
          <div className="who">
            <div><strong>{ctx.user.name}</strong>{ctx.user.isSuperAdmin && <> <span className="badge">Super Admin</span></>}</div>
            <div className="muted small" style={{ wordBreak: "break-all" }}>{ctx.user.email}</div>
            <p className="small" style={{ margin: ".4rem 0" }}>
              <Link href="/login/ganti-sandi">Ubah kata sandi</Link>
              {!ctx.user.totpEnabled && <> · <Link href="/login/2fa-setup">Aktifkan 2FA</Link></>}
            </p>
            <LogoutButton />
          </div>
        </aside>
        <main className="main">
          {openTrip && (
            <div className="card" role="alert" style={{ borderColor: "var(--bad, #b00020)" }}>
              <strong>AI dihentikan: {TRIP_LABEL[openTrip.reason as TripReason]}.</strong> {openTrip.escalatedConversations} percakapan berjalan dieskalasi ke admin. AI tidak menyala kembali sendiri.{" "}
              <Link href="/pengaturan">Tinjau di Pengaturan organisasi</Link>
            </div>
          )}
          {unnotified > 0 && (
            <div className="card" role="alert" style={{ borderColor: "var(--bad, #b00020)" }}>
              <strong>{unnotified} eskalasi penting belum diberitahukan ke staf tim.</strong> Notifikasi WhatsApp wajib (D-42) belum terkirim: periksa pengaturan notifikasi eskalasi, nomor penerima tim, dan template yang disetujui Meta. Tim tetap dapat melihat percakapannya di inbox.{" "}
              <Link href="/pengaturan">Buka Pengaturan organisasi</Link>
            </div>
          )}
          {failedEscalations > 0 && (
            <div className="card" role="alert" style={{ borderColor: "var(--bad, #b00020)" }}>
              <strong>{failedEscalations} eskalasi AI gagal dirutekan.</strong> Tim tujuan tidak ada atau nonaktif; pelanggan belum menerima pesan apa pun. Perbaiki tim tujuan eskalasi pada agent dan tangani percakapannya secara manual.{" "}
              <Link href="/inbox">Buka inbox</Link>
            </div>
          )}
          {children}
        </main>
      </div>
    </CsrfProvider>
  );
}
