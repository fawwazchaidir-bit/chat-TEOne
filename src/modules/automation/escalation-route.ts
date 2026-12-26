/**
 * Fungsi MURNI pemetaan eskalasi (dipakai pipeline nyata dan simulator; ADR-0024/0026): alasan teknis penahanan → alasan eskalasi, dan alasan → tim tujuan/pesan pengantar menurut
 * konfigurasi agent. Tanpa akses basis data, tanpa efek.
 */
import { ESCALATION_REASONS, type AgentConfigV1, type EscalationReason } from "@/modules/ai-agents";

/** Alasan teknis penahanan → alasan eskalasi aplikasi (menentukan tim tujuan dan teks pengantar; D-30). */
export function escalationReasonFor(reason: string): EscalationReason {
  if (reason.startsWith("eskalasi_model:")) {
    const r = reason.slice("eskalasi_model:".length);
    return (ESCALATION_REASONS as readonly string[]).includes(r) ? (r as EscalationReason) : "default";
  }
  if (reason === "batas_balasan_ai") return "batas_balasan_ai";
  if (reason === "lampiran") return "lampiran"; // D-51 (G4I-02): kiriman non-teks diteruskan oleh KODE, tanpa model
  if (reason === "validasi:klaim_harga" || reason === "validasi:promo_atau_kuota") return "komersial"; // G4I-04: "gratis/bebas biaya/potongan", diskon/promo/cashback/kuota terbatas tanpa sumber = klaim harga → ditangani manusia (komersial)
  if (reason === "persyaratan:kosong" || reason.startsWith("persyaratan_validasi:")) return "di_luar_knowledge"; // G4I-03: kolom persyaratan Kartu Program kosong atau isinya ditolak penjaga isi → tidak ada sumber resmi yang dapat dikirim
  if (reason === "validasi:identitas_diri") return "tanya_identitas"; // D-10: model menyebut/menyangkal identitas → eskalasi tanya_identitas
  if (reason === "validasi:janji_komersial") return "komersial"; // cicilan/jaminan lulus → ditangani manusia
  if (reason === "tautan:jadwal_tidak_layak" || reason === "brief:jadwal_tidak_layak") return "waitlist";
  // G4I-06 (ADR-0040): kartu yang berubah selama model berjalan, dan baris jadwal yang berubah selama panggilan perbaikan gaya, SENGAJA `default` (pengantar netral): perubahannya bisa berupa
  // penutupan, tetapi juga harga/tautan/cut-off yang diubah atau penerbitan ulang; pengantar `waitlist` ("jadwal berikutnya belum tersedia") akan salah untuk kasus yang bukan penutupan.
  if (reason.startsWith("kartu_tidak_aktif:") || reason === "jadwal_berubah_saat_perbaikan" || reason.startsWith("status_pendaftaran_berubah:") || reason === "validasi:status_pendaftaran_tidak_sesuai") return "default"; // G4R-02 (ADR-0044): status buka berubah/tidak sah juga pengantar netral
  return "default";
}

/** Tim tujuan untuk alasan (kolom `timId` per alasan; kosong ⇒ tim `default`) dan pesan pengantar buatan pemilik bila ada. */
export function targetTeamId(cfg: Pick<AgentConfigV1, "eskalasi">, reason: EscalationReason): { teamId: string | null; custom: string | null } {
  const own = cfg.eskalasi.find((e) => e.alasan === reason);
  const def = cfg.eskalasi.find((e) => e.alasan === "default");
  return { teamId: own?.timId ?? def?.timId ?? null, custom: own?.pesan ?? null };
}
