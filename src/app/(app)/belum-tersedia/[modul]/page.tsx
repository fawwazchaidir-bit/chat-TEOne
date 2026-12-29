import { notFound, redirect } from "next/navigation";
import { NotAvailable, PageHeader } from "@/components/ui";
import { isFeatureEnabled } from "@/modules/feature-flags";

const MODUL: Record<string, { nama: string; stage: number; ket: string; /** Pengganti kalimat "belum dibuat" bila modul sudah sebagian dibuat. */ status?: string }> = {
  inbox: { nama: "Inbox", stage: 3, ket: "Percakapan multi-channel, routing, pengambilalihan dari AI." },
  "ai-agent": { nama: "AI Agent", stage: 4, ket: "Balasan AI berbasis Kartu Program, eskalasi, simulator." },
  "kartu-program": { nama: "Kartu Program & Knowledge", stage: 4, ket: "Sumber tunggal harga, jadwal, dan tautan program." },
  knowledge: { nama: "Knowledge", stage: 4, ket: "Basis pengetahuan (teks, TXT, PDF teks, DOCX) yang diizinkan per agent." },
  "label-pipeline": { nama: "Label & Pipeline", stage: 5, ket: "Label kata kunci dan pipeline Admisi/Kemitraan/Komplain." },
  "template-followup": { nama: "Template & Follow-up", stage: 6, ket: "Template WhatsApp dan follow-up FU-1/FU-2.", status: "Sebagian modul ini sudah dibuat dan masih berada di balik feature flag yang mati. Template WhatsApp (sinkron daftar template per channel dan kirim template manual dari inbox; flag template_whatsapp) sudah ada kodenya. Follow-up otomatis FU-1/FU-2 (flag follow_up, terpisah) juga sudah ada kodenya: penjadwal dan tampilannya (panel di percakapan inbox, halaman pengaturan /follow-up, dan filter inbox). Status template dan follow-up otomatis: Terbukti simulasi (Meta tiruan); belum terbukti nyata. Hasil uji simulasi tercatat di laporan Tahap 6; belum ada uji dengan Meta sungguhan, dan skrip uji nyata dengan nomor uji belum dibuat. Tidak ada yang tampil sebelum flag-nya dinyalakan dengan keputusan pemilik; entri menu ini hanya tampil selama flag follow_up mati, dan sesudah flag menyala halaman /follow-up muncul di menu bagi pengguna berizin kelola follow-up." },
  laporan: { nama: "Laporan", stage: 5, ket: "Laporan dasar mengikuti izin channel." },
};

export default async function Page({ params }: { params: Promise<{ modul: string }> }) {
  const slug = (await params).modul;
  const m = MODUL[slug];
  if (!m) notFound();
  if (slug === "inbox" && (await isFeatureEnabled("inbox"))) redirect("/inbox"); // jangan mengaku "belum dibuat" bila modulnya sudah menyala
  if (slug === "kartu-program" && (await isFeatureEnabled("ai_agents"))) redirect("/kartu-program"); // Kartu Program ada (Tahap 4)
  if (slug === "knowledge" && (await isFeatureEnabled("ai_agents"))) redirect("/knowledge"); // Knowledge ada (Tahap 4, butir 5)
  if (slug === "ai-agent" && (await isFeatureEnabled("ai_agents"))) redirect("/ai-agents"); // AI Agents ada (Tahap 4, butir 6)
  if (["label-pipeline", "laporan"].includes(slug) && (await isFeatureEnabled("labels_pipelines"))) redirect(slug === "laporan" ? "/laporan" : "/label"); // Tahap 5 menyala
  return (
    <>
      <PageHeader icon="clock" title={m.nama} sub={<NotAvailable stage={m.stage} />} />
      <div className="card"><p>{m.ket}</p><p className="muted">{m.status ?? <>Modul ini <strong>belum dibuat</strong>. Fitur tahap berikutnya sengaja tidak dibangun sebelum tahap sebelumnya diterima.</>}</p></div>
    </>
  );
}
