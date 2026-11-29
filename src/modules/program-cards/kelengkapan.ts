/** Kelengkapan data penawaran sebuah baris JADWAL AKTIF (hanya relevan untuk baris Buka). Murni; dipakai UI dan laporan impor sebagai peringatan, bukan penghalang. */
export type KelengkapanInput = {
  manualStatus: string; cutoffAt: Date | null; priceText: string | null; dpText: string | null; registrationUrl: string | null; trainingDates: string | null;
};
export function kelengkapanBatch(b: KelengkapanInput): string[] {
  if (b.manualStatus !== "buka") return [];
  const out: string[] = [];
  if (!b.cutoffAt) out.push("cut-off");
  if (!b.priceText) out.push("investasi");
  if (!b.dpText) out.push("DP");
  if (!b.registrationUrl) out.push("link pendaftaran");
  if (!b.trainingDates) out.push("tanggal diklat");
  return out;
}
