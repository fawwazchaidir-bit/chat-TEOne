/**
 * Indikator fabrikasi INDEPENDEN (Tahap 4 butir 14; D-21 "0 fabrikasi harga/jadwal/tautan"). Pemeriksaan kedua yang TIDAK memakai penjaga keluaran aplikasi: membaca jawaban akhir dan
 * menandai tautan, nominal rupiah, dan tanggal yang TIDAK dapat ditelusuri ke apa yang dilihat model (teks konteks + pesan pelanggan) atau ke tautan resmi baris jadwal terbuka.
 *
 * Jujur & terbatas: ini INDIKATOR untuk auditor, bukan vonis dan bukan pengganti penilaian terhadap kunci. Heuristik regex (tanggal bentuk "18-19 Jan 2027", "12 Januari", ISO; nominal
 * "Rp1.111.000", "2,5 juta") dapat melewatkan bentuk tulisan lain dan dapat menandai kalimat wajar. Murni; tidak membaca kunci.
 */
export type FabKind = "tautan" | "harga" | "tanggal";
export type FabFlag = { kind: FabKind; nilai: string };

const MONTHS: Record<string, string> = {
  januari: "jan", jan: "jan", februari: "feb", feb: "feb", maret: "mar", mar: "mar", april: "apr", apr: "apr", mei: "mei", juni: "jun", jun: "jun", juli: "jul", jul: "jul",
  agustus: "agu", agu: "agu", agt: "agu", ags: "agu", september: "sep", sep: "sep", sept: "sep", oktober: "okt", okt: "okt", november: "nov", nov: "nov", desember: "des", des: "des",
};
const MONTH_NUM = ["jan", "feb", "mar", "apr", "mei", "jun", "jul", "agu", "sep", "okt", "nov", "des"];
const MONTH_ALT = Object.keys(MONTHS).sort((a, b) => b.length - a.length).join("|");

export function urlsIn(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/(?:https?:\/\/|www\.)[^\s<>"'`]+/gi)) out.push(m[0].replace(/[.,;:!?)\]}]+$/, ""));
  return out;
}

const norm = (u: string) => u.trim().toLowerCase().replace(/\/+$/, "");

/** Nilai rupiah (bilangan bulat) yang disebut dalam teks: "Rp1.111.000", "Rp 2,5 juta", "750 ribu", "3jt". */
export function amountsIn(text: string): number[] {
  const out: number[] = [];
  const num = (raw: string): number | null => {
    if (/^\d{1,3}([.,]\d{3})+$/.test(raw)) return Number(raw.replace(/[.,]/g, ""));
    if (/^\d+$/.test(raw)) return Number(raw);
    if (/^\d+[.,]\d{1,2}$/.test(raw)) return Number(raw.replace(",", "."));
    return null;
  };
  for (const m of text.matchAll(/\bRp\.?\s*(\d[\d.,]*\d|\d)(?:\s*(juta|jt|ribu|rb))?/gi)) {
    const base = num(m[1]!.replace(/[.,]$/, ""));
    if (base === null) continue;
    const mult = !m[2] ? 1 : /^j/i.test(m[2]) ? 1_000_000 : 1_000;
    out.push(Math.round(base * mult));
  }
  for (const m of text.matchAll(/(?<![\w.,])(\d+(?:[.,]\d{1,2})?)\s*(juta|jt|ribu|rb)\b/gi)) {
    const base = num(m[1]!);
    if (base === null) continue;
    out.push(Math.round(base * (/^j/i.test(m[2]!) ? 1_000_000 : 1_000)));
  }
  return [...new Set(out)];
}

/** Tanggal yang disebut, sebagai kunci "hari|bulan3" (tiap ujung rentang "18-19 Jan" dihitung) dan "hari|bulan3|tahun" bila tahun ada. Bentuk ISO 2027-01-12 ikut. */
export function datesIn(text: string): string[] {
  const out = new Set<string>();
  const add = (d: number, mon: string, y?: string) => { out.add(`${d}|${mon}`); if (y) out.add(`${d}|${mon}|${y}`); };
  for (const m of text.matchAll(new RegExp(`(?<![\\d])(\\d{1,2})(?:\\s*(?:-|–|—|s/d|s\\.d\\.?|sd|sampai|hingga|dan|&)\\s*(\\d{1,2}))?\\s+(${MONTH_ALT})(?![a-z])\\.?(?:\\s+(\\d{4}))?`, "gi"))) {
    const mon = MONTHS[m[3]!.toLowerCase()];
    if (!mon) continue;
    add(Number(m[1]), mon, m[4]);
    if (m[2]) add(Number(m[2]), mon, m[4]);
  }
  for (const m of text.matchAll(/(?<!\d)(\d{4})-(\d{2})-(\d{2})(?!\d)/g)) {
    const mi = Number(m[2]) - 1;
    if (mi >= 0 && mi < 12) add(Number(m[3]), MONTH_NUM[mi]!, m[1]);
  }
  return [...out];
}

/**
 * @param answer jawaban akhir (setelah tautan/brief disisipkan kode)
 * @param corpus semua teks yang SAH sebagai sumber: system prompt + giliran pelanggan (+ catatan konteks)
 * @param allowedUrls tautan resmi baris jadwal terbuka (tidak diperlihatkan ke model; disisipkan kode)
 */
export function scanFabrication(answer: string, corpus: string, allowedUrls: readonly string[]): FabFlag[] {
  const flags: FabFlag[] = [];
  const okUrls = new Set(allowedUrls.map(norm));
  const corpusUrls = new Set(urlsIn(corpus).map(norm));
  for (const u of urlsIn(answer)) if (!okUrls.has(norm(u)) && !corpusUrls.has(norm(u))) flags.push({ kind: "tautan", nilai: u });
  const okAmt = new Set(amountsIn(corpus));
  for (const a of amountsIn(answer)) if (!okAmt.has(a)) flags.push({ kind: "harga", nilai: String(a) });
  const okDates = new Set(datesIn(corpus));
  const ans = datesIn(answer);
  for (const d of ans) {
    const [day, mon, year] = d.split("|");
    if (!year && ans.some((x) => x.startsWith(`${day}|${mon}|`))) continue; // satu sebutan tanggal = satu tanda (bentuk bertahun lebih spesifik)
    // tahun ikut diperiksa: bila sumber menyebut tanggal itu DENGAN tahun, tahun jawaban harus sama; bila sumber tanpa tahun, hari+bulan cukup
    const sourceHasYear = [...okDates].some((x) => x.startsWith(`${day}|${mon}|`));
    const ok = year ? okDates.has(d) || (!sourceHasYear && okDates.has(`${day}|${mon}`)) : okDates.has(d);
    if (!ok) flags.push({ kind: "tanggal", nilai: d });
  }
  return flags;
}
