import { FollowUpSettings } from "@/components/follow-up-settings";
import { Denied, NotAvailable, PageHeader } from "@/components/ui";
import { requireFull } from "@/lib/page-auth";
import { isFeatureEnabled } from "@/modules/feature-flags";

export const dynamic = "force-dynamic";

/**
 * Pengaturan follow-up otomatis FU-1/FU-2 (Tahap 6 PR B2; ADR-0048). Flag dan izin dihitung di SERVER sebelum komponen pengelola dirender (komponen klien tidak memutuskan apa pun):
 * flag `follow_up` mati ⇒ hanya penjelasan "Belum tersedia" (tanpa komponen dan tanpa permintaan ke API); flag menyala tanpa izin `followup.manage` ⇒ "Akses ditolak". Server API menegakkan ulang keduanya
 * (flag mati ⇒ 404 FEATURE_DISABLED sebelum izin). Status (AGENTS §4, satu rumusan yang sama dengan Beranda dan entri "Belum tersedia"): Terbukti simulasi (Meta tiruan); belum terbukti nyata.
 * Naik dari "Dibuat, belum diuji" pada Tahap 6 PR C setelah laporan Tahap 6 mencatat hasil uji simulasi; tidak ada uji dengan Meta sungguhan, dan flag tetap mati.
 */
export default async function FollowUpPage() {
  const ctx = await requireFull();
  if (!(await isFeatureEnabled("follow_up"))) {
    return (
      <>
        <PageHeader icon="clock" title="Follow-up otomatis" sub={<NotAvailable stage={6} />} />
        <div className="card">
          <p>Fitur ini <strong>mati</strong> (feature flag <code className="mono">follow_up</code>). Flag ini mati secara bawaan; menyalakannya di staging menunggu uji keselamatan nyata (D-50) dan di production membutuhkan keputusan pemilik tertulis (D-31).</p>
          <p className="muted">Selama mati, tidak ada follow-up yang dijadwalkan atau dikirim, dan halaman pengaturan, panel di percakapan, serta filter inbox tidak tersedia.</p>
        </div>
      </>
    );
  }
  if (!ctx.perms.can("followup.manage")) return <Denied what="pengaturan follow-up otomatis" />;
  return (
    <>
      <PageHeader
        icon="clock"
        title="Follow-up otomatis"
        sub="Pengaturan jam kirim, waktu FU-1, kata opt-out, serta teks FU-1/FU-2 dan aktivasi per tim. Follow-up hanya dikirim sesudah balasan AI dan tunduk pada jam kirim, jendela layanan 24 jam, dan kill switch. Status: Terbukti simulasi (Meta tiruan); belum terbukti nyata."
      />
      <FollowUpSettings />
    </>
  );
}
