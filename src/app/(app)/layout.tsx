import Link from "next/link";
import type { ReactNode } from "react";
import { AppShell, type ShellGroup, type ShellItem, type ShellModule } from "@/components/app-shell";
import { CsrfProvider } from "@/components/client";
import { requireFull } from "@/lib/page-auth";
import { countFailedEscalations, countUnnotifiedEscalations, getOpenTrip, TRIP_LABEL, type TripReason } from "@/modules/ai-agents";
import { isFeatureEnabled } from "@/modules/feature-flags";

/** Modul tahap berikutnya: tampil sebagai menu "Belum tersedia" (bukan fitur). */
const FUTURE = {
  aiAgent: { href: "/belum-tersedia/ai-agent", label: "AI Agent", icon: "bot", stage: 4 },
  kartu: { href: "/belum-tersedia/kartu-program", label: "Kartu Program & Knowledge", icon: "card", stage: 4 },
  labelPipeline: { href: "/belum-tersedia/label-pipeline", label: "Label & Pipeline", icon: "tag", stage: 5 },
  templateFollowup: { href: "/belum-tersedia/template-followup", label: "Template & Follow-up", icon: "clock", stage: 6 },
  laporan: { href: "/belum-tersedia/laporan", label: "Laporan", icon: "chart", stage: 5 },
} satisfies Record<string, ShellItem>;
const MENU_ICON: Record<string, string> = {
  "/inbox": "inbox", "/balasan-cepat": "reply", "/ai-agents": "bot", "/knowledge": "book", "/kartu-program": "card", "/jadwal-aktif": "calendar", "/simulator": "flask",
  "/pipeline": "crm", "/label": "tag", "/laporan": "chart", "/follow-up": "clock",
  "/pengaturan": "building", "/pengguna": "user", "/peran": "shield", "/tim": "team", "/channel": "channel", "/integrasi": "plug", "/audit": "log", "/kill-switch": "power",
};
const FUTURE_INBOX: ShellItem = { href: "/belum-tersedia/inbox", label: "Inbox", icon: "inbox", stage: 3 };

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
  // Tahap 6 PR B2 (ADR-0048): follow-up otomatis = tautan nyata HANYA bila flag `follow_up` menyala DAN pengguna berizin kelola. Entri "Template & Follow-up — Belum tersedia" hanya tampil selama flag MATI: bila flag menyala tetapi
  // pengguna tidak berizin kelola, entri itu menyesatkan (fitur sudah menyala), jadi tidak ditampilkan sama sekali. Menyembunyikan menu bukan penjaga (halaman/API memeriksa ulang).
  const followUpOn = await isFeatureEnabled("follow_up");
  const seeFollowUp = followUpOn && p.can("followup.manage");
  // ── Menu per modul: [href, label, tampil?] (dihitung dari izin; halaman/API tetap memeriksa izin sendiri) ──
  const items = (rows: [string, string, boolean][]): ShellItem[] => rows.filter(([, , show]) => show).map(([href, label]) => ({ href, label, icon: MENU_ICON[href] ?? "file" }));
  const chatItems: ShellItem[] = [
    ...(inboxOn ? items([["/inbox", "Inbox", p.canAny("chat.view")]]) : [FUTURE_INBOX]),
    ...items([["/balasan-cepat", "Balasan cepat", inboxOn && p.canAny("quickreply.manage")]]),
  ];
  const aiItems: ShellItem[] = [
    ...items([
      ["/ai-agents", "AI Agents", seeAgents],
      ["/knowledge", "Knowledge", seeKnowledge],
      ["/kartu-program", "Kartu Program", seeCards],
      ["/jadwal-aktif", "Jadwal Aktif", seeCards],
      ["/simulator", "Simulator AI", seeSimulator],
    ]),
    // Saat flag ai_agents menyala, Kartu Program, Jadwal Aktif, Knowledge, dan AI Agents tampil sebagai menu nyata; entri "AI Agent" dan "Kartu Program & Knowledge" tidak lagi ditampilkan.
    ...(cardsOn ? [] : [FUTURE.aiAgent, FUTURE.kartu]),
    ...(seeFollowUp ? items([["/follow-up", "Follow-up otomatis", true]]) : followUpOn ? [] : [FUTURE.templateFollowup]),
  ];
  // Tahap 5: flag mati ⇒ tetap "Belum tersedia"; flag menyala ⇒ tautan nyata hanya untuk yang berizin.
  const crmItems: ShellItem[] = (await isFeatureEnabled("labels_pipelines"))
    ? items([
        ["/pipeline", "Pipeline", p.canAny("pipeline.view")],
        ["/label", "Label & aturan", ["label.view", "label.manage", "label.apply", "labelrule.view", "labelrule.manage", "labelrule.simulate"].some((k) => p.canAny(k))],
        ["/laporan", "Laporan", p.canAny("report.view")],
      ])
    : [FUTURE.labelPipeline, FUTURE.laporan];
  const adminGroups: ShellGroup[] = [
    { title: "Organisasi", items: items([
      ["/pengaturan", "Pengaturan organisasi", ctx.user.isSuperAdmin || p.can("user.manage") || p.can("role.manage")],
      ["/pengguna", "Pengguna", p.can("user.manage")],
      ["/peran", "Peran & izin", p.can("role.manage") || p.can("user.manage")],
      ["/tim", "Tim", p.can("team.manage")],
    ]) },
    { title: "Inbox & Channel", items: items([
      ["/channel", "Channel", p.canAny("channel.view")],
      ["/integrasi", "Alat uji integrasi", p.canAny("integration.test")],
    ]) },
    { title: "Data & Keamanan", items: items([
      ["/audit", "Audit log", p.can("audit.view")],
      ["/kill-switch", "Kill switch & flag", p.can("killswitch.manage")],
    ]) },
  ].filter((g) => g.items.length > 0);

  const firstHref = (items: ShellItem[]) => (items.find((i) => i.stage === undefined) ?? items[0])?.href ?? "/dashboard";
  const modules: ShellModule[] = [];
  if (chatItems.length) modules.push({ key: "chat", label: "Chat", title: "Chat & Inbox", icon: "chat", href: firstHref(chatItems), groups: [{ items: chatItems }] });
  modules.push({ key: "ai", label: "AI", title: "Otomasi AI", icon: "sparkles", href: firstHref(aiItems), groups: [{ items: aiItems }] });
  if (crmItems.length) modules.push({ key: "crm", label: "CRM", title: "CRM & Laporan", icon: "crm", href: firstHref(crmItems), groups: [{ items: crmItems }] });
  const adminItems = adminGroups.flatMap((g) => g.items);
  if (adminItems.length) modules.push({ key: "admin", label: "Admin", title: "Pengaturan", icon: "settings", href: firstHref(adminItems), groups: adminGroups, bottom: true });
  // Beranda: ringkasan + pintasan ke semua menu yang dapat diakses (satu tempat untuk menemukan halaman).
  modules.unshift({
    key: "beranda", label: "Beranda", title: "Beranda", icon: "home", href: "/dashboard",
    groups: [{ items: [{ href: "/dashboard", label: "Ringkasan", icon: "home" }] }, ...modules.flatMap((m) => m.groups.map((g, i) => ({ title: i === 0 ? m.title + (g.title ? ` · ${g.title}` : "") : g.title, items: g.items })))],
  });
  const hasAlert = !!openTrip || unnotified > 0 || failedEscalations > 0;

  return (
    <CsrfProvider token={ctx.csrfToken}>
      <AppShell modules={modules} user={{ name: ctx.user.name, email: ctx.user.email, isSuperAdmin: ctx.user.isSuperAdmin, totpEnabled: ctx.user.totpEnabled }}>
        {hasAlert && (
          <div className="alerts">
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
          </div>
        )}
        {children}
      </AppShell>
    </CsrfProvider>
  );
}
