/**
 * Gerbang nama+kota (D-48; ADR-0036 §9). KODE yang menyusun dan memutuskan; model hanya mengklasifikasi. Pelanggan BARU (bukan `isReturningCustomer`) yang nama ATAU kotanya belum ada di memori
 * dan permintaannya belum mencapai 2 kali: bila model memutuskan "jawab", yang terkirim HANYA teks permintaan dari kode (0 harga, 0 tanggal, 0 tautan, 0 alamat, 0 brief). Eskalasi tetap berjalan
 * biasa tanpa permintaan nama.
 *
 * Sapaan pada templat sebagian: sebutan yang diketik pelanggan > tebakan model dari nama (R70-05) > "Bapak/Ibu" (ADR-0036 §9).
 *
 * Teks: permintaan ke-1 dan ke-2 = teks RESMI dari konfigurasi agent (dikirim persis; dikecualikan dari batas gaya model, tetap melewati `guardFinal`). Pelanggan yang baru memberi SEBAGIAN
 * (nama saja / kota saja) ditanya bagian yang kurang dengan templat tetap di bawah (pola contoh C pemilik), dihitung sebagai permintaan berikutnya. Setelah 2 permintaan, gerbang selesai untuk
 * percakapan itu (sapaan "Bapak/Ibu"; tidak ada permintaan ke-3).
 */
import type { AgentConfigV1 } from "@/modules/ai-agents";
import type { CustomerFacts } from "./customer-facts";
import type { SapaanTebakan } from "./ai-output";

export const GATE_MAX_REQUESTS = 2;
export type GateKind = "ke1" | "ke2" | "sebagian_nama" | "sebagian_kota";
export type GateInfo = { kind: GateKind; /** permintaan ke- (1 atau 2) */ request: number };

/** Gerbang aktif untuk agent ini hanya bila KEDUA teks resmi terisi (versi baru wajib; versi lama sebelum D-48 = tanpa gerbang). */
export const gateConfigured = (c: Pick<AgentConfigV1, "teksTanyaNamaKota" | "teksTanyaNamaKotaUlang">): boolean => c.teksTanyaNamaKota.trim() !== "" && c.teksTanyaNamaKotaUlang.trim() !== "";

/**
 * Sapaan untuk nama yang SUDAH tervalidasi (D-38 pilihan (i); R70-05). Urutan prioritas:
 *   1. sebutan yang DIKETIK pelanggan di depan nama ("Bu Rina", "Pak Andi"; penyebutan terakhir menang — koreksi pelanggan diikuti);
 *   2. tebakan model dari nama (`sapaan_pelanggan`, enum "Pak"|"Bu" yang sudah disaring KODE);
 *   3. "Bapak/Ibu" (jenis kelamin tidak jelas / tidak ada tebakan).
 * Model hanya menyumbang enum; teks gerbang tetap disusun KODE.
 */
export function salutationFor(nama: string, customerTexts: readonly string[], tebakan?: SapaanTebakan | null): string {
  // Normalisasi apostrof seperti `deriveCustomerFacts` (’ → '): nama di memori sudah dinormalkan, teks pelanggan belum (review R70-05 A-02).
  const norm = (x: string) => x.normalize("NFKC").replace(/[’‘`´]/g, "'");
  const esc = norm(nama).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Penyebutan TERAKHIR yang menang (pelanggan yang mengoreksi sebutan "Pak" → "Bu" harus diikuti); teks berurutan dari yang terlama.
  for (let i = customerTexts.length - 1; i >= 0; i--) {
    const all = [...norm(customerTexts[i]!).matchAll(new RegExp(`(?<![\\p{L}])(pak|bapak|bpk|mas|bu|ibu|mbak|mba)\\s+${esc}(?![\\p{L}])`, "giu"))];
    const m = all.at(-1);
    if (m) return /^(?:pak|bapak|bpk|mas)$/i.test(m[1]!) ? "Pak" : "Bu"; // Mas ⇒ Pak, Mbak ⇒ Bu (kosakata sapaan D-38 hanya Pak/Bu)
  }
  return tebakan === "Pak" || tebakan === "Bu" ? tebakan : "Bapak/Ibu";
}

/** Penutup "Terima kasih…": emoji 🙏 hanya bila diizinkan konfigurasi agent (pola contoh C), jika tidak titik. */
const thanksEnd = (c: Pick<AgentConfigV1, "emoji">) => (c.emoji.mode === "terbatas" && c.emoji.diizinkan.includes("🙏") ? " 🙏" : ".");

/**
 * Menentukan permintaan gerbang. `null` = gerbang tidak berlaku (data lengkap, atau permintaan sudah 2×). Sebagian data ⇒ templat sebagian; tidak ada data ⇒ teks resmi ke-1 (belum pernah
 * diminta) atau ke-2.
 */
export function composeGate(i: { config: AgentConfigV1; known: CustomerFacts; requests: number; customerTexts: readonly string[]; /** Tebakan sapaan dari model (R70-05); kalah dari sebutan yang diketik pelanggan */ tebakanSapaan?: SapaanTebakan | null }): { text: string; info: GateInfo } | null {
  const { config: c, known, requests } = i;
  if (known.nama && known.kota) return null;
  if (requests >= GATE_MAX_REQUESTS) return null;
  const request = requests + 1;
  const end = thanksEnd(c);
  if (known.nama && !known.kota) {
    const sap = salutationFor(known.nama, i.customerTexts, i.tebakanSapaan);
    return { text: `Terima kasih, ${sap} ${known.nama}${end} Boleh tahu ${sap} ${known.nama} dari kota mana?`, info: { kind: "sebagian_kota", request } };
  }
  if (known.kota && !known.nama) return { text: `Terima kasih${end} Boleh tahu dengan Bapak/Ibu siapa?`, info: { kind: "sebagian_nama", request } };
  return requests === 0 ? { text: c.teksTanyaNamaKota.trim(), info: { kind: "ke1", request } } : { text: c.teksTanyaNamaKotaUlang.trim(), info: { kind: "ke2", request } };
}
