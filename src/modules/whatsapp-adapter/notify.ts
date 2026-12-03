/**
 * Muatan pesan TEMPLATE ke nomor staf (notifikasi eskalasi; D-42, ADR-0025). Bentuk payload Meta hanya dibuat di adapter (AGENTS §5).
 * Pengiriman (batas kecepatan, panggilan tunggal tanpa percobaan ulang buta, klasifikasi hasil) dilakukan pemanggil seperti `executeSend`.
 */
import { buildTemplate } from "./client";

/** Parameter badan template: teks satu baris, tanpa baris baru/tab (aturan Meta), dibatasi panjang; kosong → "-". */
export const templateParam = (v: string): string => v.replace(/[\r\n\t]+/g, " ").replace(/ {2,}/g, " ").trim().slice(0, 120) || "-";

export function buildStaffTemplate(i: { to: string; name: string; language: string; bodyParams: string[]; opaque?: string }) {
  const components = i.bodyParams.length ? [{ type: "body", parameters: i.bodyParams.map((t) => ({ type: "text", text: templateParam(t) })) }] : [];
  return buildTemplate(i.to, i.name, i.language, components, i.opaque);
}
