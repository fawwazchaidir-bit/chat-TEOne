/**
 * Pemeriksa FAKTA pada teks bebas (Tahap 4; G4I-03/G4I-04; ADR-0039). Fungsi MURNI tanpa dependensi, SATU sumber kebenaran untuk dua pemakai:
 *   • penjaga keluaran jalur balasan (`output-guard.ts` / `ai-output.ts`): menahan tanggal, nominal, tautan, tempat, dan persyaratan yang ditulis MODEL tetapi tidak berasal dari sumber resmi;
 *   • indikator fabrikasi set uji (`ai-testset/fabrication.ts` memakai `datesIn` yang sama) — kode pemeriksa tanggal TIDAK diduplikasi.
 * Semua heuristik regex; batas jujurnya ditulis di ADR-0039 §6. Tidak membaca basis data, tidak ada efek.
 */

// ───────────────────────────── Tanggal ─────────────────────────────
const MONTHS: Record<string, string> = {
  januari: "jan", jan: "jan", februari: "feb", feb: "feb", maret: "mar", mar: "mar", april: "apr", apr: "apr", mei: "mei", juni: "jun", jun: "jun", juli: "jul", jul: "jul",
  agustus: "agu", agu: "agu", agt: "agu", ags: "agu", september: "sep", sep: "sep", sept: "sep", oktober: "okt", okt: "okt", november: "nov", nov: "nov", desember: "des", des: "des",
};
const MONTH_NUM = ["jan", "feb", "mar", "apr", "mei", "jun", "jul", "agu", "sep", "okt", "nov", "des"];
const MONTH_ALT = Object.keys(MONTHS).sort((a, b) => b.length - a.length).join("|");
const MONTH_FULL = "januari|februari|maret|april|mei|juni|juli|agustus|september|oktober|november|desember";
const SEP = String.raw`(?:-|–|—|s/d|s\.d\.?|sd|sampai|hingga|dan|&)`;
/** Daftar/rentang hari: "16", "16–17", "16 dan 17", "14, 15, 16 dan 17" (tiap angka dihitung). */
const DAYLIST = String.raw`\d{1,2}(?:\s*(?:,|${SEP})\s*\d{1,2})*`;
const daysOf = (list: string) => (list.match(/\d{1,2}/g) ?? []).map(Number);

/** Pola "daftar-hari bulan [yyyy]" (bulan penuh/singkatan; spasi opsional: "28Des"). Dipakai bersama untuk mengambil kunci DAN menutup (mask) rentang yang sudah dihitung. */
const TEXT_DATE_RE = () => new RegExp(`(?<![\\d])(${DAYLIST})\\s*(${MONTH_ALT})(?![a-z])\\.?(?:\\s+(\\d{4}))?`, "gi");
const ISO_DATE_RE = () => /(?<!\d)(\d{4})-(\d{2})-(\d{2})(?!\d)/g;
/** Numerik hari-dulu: 16/12/2026, 16-12-2026, 16.12.2026. */
const NUM_DATE_RE = () => /(?<![\d.,])(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?![\d])/g;
/** Numerik dengan tahun 2 digit, hanya bertanda "/": 5/3/27 (tanpa tahun, mis. "24/7", sengaja TIDAK dibaca tanggal). */
const NUM_DATE2_RE = () => /(?<![\d.,/])(\d{1,2})\/(\d{1,2})\/(\d{2})(?![\d/])/g;

/**
 * Tanggal yang disebut, sebagai kunci "hari|bulan3" (tiap angka pada daftar/rentang dihitung) dan "hari|bulan3|tahun" bila tahun ada. Bentuk ISO 2027-01-12, numerik 12/01/2027, dan 5/3/27 ikut.
 * (Dipindahkan dari `ai-testset/fabrication.ts`; bentuk lama tetap terbaca sama. Tambahan sejak ADR-0039: daftar hari "14, 15, 16 dan 17 Desember", "28Des", tahun 2 digit "5/3/27".)
 */
export function datesIn(text: string): string[] {
  const out = new Set<string>();
  const add = (d: number, mon: string, y?: string) => { out.add(`${d}|${mon}`); if (y) out.add(`${d}|${mon}|${y}`); };
  for (const m of text.matchAll(TEXT_DATE_RE())) {
    const mon = MONTHS[m[2]!.toLowerCase()];
    if (!mon) continue;
    for (const d of daysOf(m[1]!)) add(d, mon, m[3]);
  }
  for (const m of text.matchAll(ISO_DATE_RE())) {
    const mi = Number(m[2]) - 1;
    if (mi >= 0 && mi < 12) add(Number(m[3]), MONTH_NUM[mi]!, m[1]);
  }
  for (const m of text.matchAll(NUM_DATE_RE())) {
    const d = Number(m[1]), mi = Number(m[2]) - 1;
    if (mi >= 0 && mi < 12 && d >= 1 && d <= 31) add(d, MONTH_NUM[mi]!, m[3]);
  }
  for (const m of text.matchAll(NUM_DATE2_RE())) {
    const d = Number(m[1]), mi = Number(m[2]) - 1;
    if (mi >= 0 && mi < 12 && d >= 1 && d <= 31) add(d, MONTH_NUM[mi]!, `20${m[3]}`);
  }
  return [...out];
}

export type DateClaims = {
  /** kunci penuh "d|mon" / "d|mon|yyyy" (sama dengan `datesIn`) */
  full: string[];
  /** "tanggal 5", "tgl 17-19", "tanggal 16, 28, 30" (hanya hari) */
  harian: number[];
  /** nama bulan tanpa hari ("bulan Maret", "awal Mar", "Maret") */
  bulan: string[];
  /** "Maret 2027" → "mar|2027" */
  bulanTahun: string[];
  /** tahun telanjang 2000–2099 ("tahun 2027") */
  tahun: string[];
  /** hari + tanggal bertahun ("Rabu, 16 Desember 2026"): untuk uji kesesuaian hari */
  hariTanggal: { hari: number; day: number; mon: string; year: string }[];
};

const WEEKDAY: Record<string, number> = { minggu: 0, ahad: 0, senin: 1, selasa: 2, rabu: 3, kamis: 4, jumat: 5, "jum'at": 5, sabtu: 6 };
const WEEKDAY_ALT = "minggu|ahad|senin|selasa|rabu|kamis|jumat|jum'at|sabtu";
const blank = (s: string, start: number, len: number) => s.slice(0, start) + " ".repeat(len) + s.slice(start + len);

/** Semua jenis klaim tanggal pada teks (tanggal penuh, hanya hari, bulan, bulan+tahun, tahun, hari+tanggal). */
export function dateClaimsIn(text: string): DateClaims {
  const full = datesIn(text);
  // 1) tutup (mask) semua tanggal penuh agar bagiannya tidak dihitung lagi sebagai bulan/tahun/hari
  let masked = text;
  const mask = (re: RegExp) => { for (const m of [...masked.matchAll(re)]) masked = blank(masked, m.index!, m[0].length); };
  const hariTanggal: DateClaims["hariTanggal"] = [];
  for (const m of text.matchAll(new RegExp(`\\b(${WEEKDAY_ALT})\\b\\s*,?\\s*(\\d{1,2})\\s+(${MONTH_ALT})(?![a-z])\\.?\\s+(\\d{4})`, "gi"))) {
    const mon = MONTHS[m[3]!.toLowerCase()];
    if (mon) hariTanggal.push({ hari: WEEKDAY[m[1]!.toLowerCase()] ?? 0, day: Number(m[2]), mon, year: m[4]! });
  }
  mask(TEXT_DATE_RE()); mask(ISO_DATE_RE()); mask(NUM_DATE_RE()); mask(NUM_DATE2_RE());
  // 2) hanya hari: "tanggal 5", "tgl. 17-19", "tanggal 16, 28, 30"
  const harian: number[] = [];
  for (const m of [...masked.matchAll(new RegExp(String.raw`\b(?:tanggal|tgl)\.?\s*(${DAYLIST})(?!\d)`, "gi"))]) {
    harian.push(...daysOf(m[1]!));
    masked = blank(masked, m.index!, m[0].length);
  }
  // 3) bulan + tahun, lalu bulan saja (penuh atau singkatan bila didahului "bulan/awal/akhir/pertengahan"), lalu tahun telanjang
  const bulanTahun: string[] = [];
  for (const m of [...masked.matchAll(new RegExp(`\\b(${MONTH_FULL})\\s+(\\d{4})\\b`, "gi"))]) {
    bulanTahun.push(`${MONTHS[m[1]!.toLowerCase()]}|${m[2]}`);
    masked = blank(masked, m.index!, m[0].length);
  }
  const bulan: string[] = [];
  for (const m of [...masked.matchAll(new RegExp(`\\b(?:bulan|awal|akhir|pertengahan|medio)\\s+(${MONTH_ALT})(?![a-z])`, "gi"))]) { bulan.push(MONTHS[m[1]!.toLowerCase()]!); masked = blank(masked, m.index!, m[0].length); }
  for (const m of [...masked.matchAll(new RegExp(`\\b(${MONTH_FULL})\\b`, "gi"))]) { bulan.push(MONTHS[m[1]!.toLowerCase()]!); masked = blank(masked, m.index!, m[0].length); }
  const tahun: string[] = [];
  for (const m of [...masked.matchAll(/(?<![\w-])(20\d{2})[-/](20\d{2})(?![\w-])/g)]) { tahun.push(m[1]!, m[2]!); masked = blank(masked, m.index!, m[0].length); } // rentang tahun "2026-2029", "2027/2028" ("KPK-2026-2027" bukan rentang)
  for (const m of masked.matchAll(/(?<![\d.,/-])\b(20\d{2})\b(?![.,/-]?\d)/g)) tahun.push(m[1]!);
  return { full, harian, bulan, bulanTahun, tahun, hariTanggal };
}

export type DateFacts = {
  full: Set<string>; days: Set<number>; months: Set<string>; years: Set<string>;
  /** pasangan "mon|yyyy" yang BENAR-BENAR tertulis (tanggal bertahun, "Maret 2027") — bulan dan tahun tidak boleh dikawinkan silang */
  monthYears: Set<string>;
  /** bulan yang punya setidaknya satu pasangan bertahun pada sumber */
  monthsWithYear: Set<string>;
  /** tahun yang hanya sah untuk klaim TAHUN TELANJANG (mis. "SKKNI Nomor 333 Tahun 2020" pada teks Kartu Program); tidak sah untuk tanggal jadwal/tutup pendaftaran */
  refYears: Set<string>;
};

/** Tahun acuan resmi dari teks kartu (tanpa baris kepala "Versi … | Diperbarui … | Tinjau ulang …"): hanya untuk klaim tahun telanjang. */
export function refYearsFrom(texts: readonly (string | null | undefined)[]): string[] {
  const out = new Set<string>();
  for (const t of texts) {
    if (!t) continue;
    for (const line of t.split(/\r?\n/)) {
      if (/\b(?:versi|diperbarui|tinjau\s+ulang)\b/i.test(line)) continue;
      for (const m of line.matchAll(/(?<![\d.,/-])\b(20\d{2})\b(?![.,/-]?\d)/g)) out.add(m[1]!);
    }
  }
  return [...out];
}

/** Fakta tanggal yang SAH dari sekumpulan teks sumber (kolom jadwal terpilih; pesan pelanggan sendiri). */
export function dateFactsFrom(sources: readonly (string | null | undefined)[], refTexts: readonly (string | null | undefined)[] = []): DateFacts {
  const f: DateFacts = { full: new Set(), days: new Set(), months: new Set(), years: new Set(), monthYears: new Set(), monthsWithYear: new Set(), refYears: new Set(refYearsFrom(refTexts)) };
  for (const s of sources) {
    if (!s) continue;
    const c = dateClaimsIn(s);
    for (const k of c.full) {
      f.full.add(k);
      const [d, mon, y] = k.split("|");
      f.days.add(Number(d)); f.months.add(mon!);
      if (y) { f.years.add(y); f.monthYears.add(`${mon}|${y}`); f.monthsWithYear.add(mon!); }
    }
    for (const d of c.harian) f.days.add(d);
    for (const m of c.bulan) f.months.add(m);
    for (const bt of c.bulanTahun) { const [m, y] = bt.split("|"); f.months.add(m!); f.years.add(y!); f.monthYears.add(bt); f.monthsWithYear.add(m!); }
    for (const y of c.tahun) f.years.add(y);
  }
  return f;
}

export type FactCheck = { ok: true } | { ok: false; detail: string };

/**
 * Setiap ungkapan tanggal di `text` harus cocok dengan `facts`. Aturan (dokumen ADR-0039 §3.1):
 *  • tanggal penuh tanpa tahun: harus ada sebagai hari+bulan pada sumber; dengan tahun: harus ada persis, ATAU sumber memuat hari+bulan itu tanpa tahun dan tahun tersebut sah dari tanggal sumber lain;
 *  • "tanggal N" (juga daftar "tanggal 16, 28"): tiap N harus hari pada sumber; bulan saja ("bulan Maret", "awal Mar"): bulan harus ada pada sumber;
 *  • "Maret 2027": PASANGAN bulan+tahun harus tertulis pada sumber (bulan dan tahun tidak boleh dikawinkan silang); bulan yang di sumber hanya tanpa tahun cukup dengan tahun sah dari sumber lain;
 *  • tahun telanjang 2000–2099 harus ada pada sumber (atau pada tahun acuan teks Kartu Program, `refYears`);
 *  • hari+tanggal bertahun ("Rabu, 16 Desember 2026"): nama hari harus sesuai kalender.
 * Ungkapan relatif ("besok", "minggu depan") tidak dinilai (batas jujur).
 */
export function checkDateClaims(text: string, facts: DateFacts): FactCheck {
  const c = dateClaimsIn(text);
  for (const k of c.full) {
    const [d, mon, y] = k.split("|") as [string, string, string | undefined];
    if (!y && c.full.some((x) => x.startsWith(`${d}|${mon}|`))) continue; // satu sebutan = satu tanda; bentuk bertahun lebih spesifik
    if (!y) { if (!facts.full.has(k)) return { ok: false, detail: `tanggal:${k}` }; continue; }
    if (facts.full.has(k)) continue;
    const sourceHasYear = [...facts.full].some((x) => x.startsWith(`${d}|${mon}|`));
    if (!sourceHasYear && facts.full.has(`${d}|${mon}`) && facts.years.has(y)) continue;
    return { ok: false, detail: `tanggal:${k}` };
  }
  for (const d of c.harian) if (!facts.days.has(d)) return { ok: false, detail: `hari:${d}` };
  for (const m of c.bulan) if (!facts.months.has(m)) return { ok: false, detail: `bulan:${m}` };
  for (const bt of c.bulanTahun) {
    const [m, y] = bt.split("|") as [string, string];
    if (facts.monthYears.has(bt)) continue;
    if (!facts.monthsWithYear.has(m) && facts.months.has(m) && facts.years.has(y)) continue;
    return { ok: false, detail: `bulan_tahun:${bt}` };
  }
  for (const y of c.tahun) if (!facts.years.has(y) && !facts.refYears.has(y)) return { ok: false, detail: `tahun:${y}` };
  for (const h of c.hariTanggal) {
    const dow = new Date(Date.UTC(Number(h.year), MONTH_NUM.indexOf(h.mon), h.day)).getUTCDay();
    if (dow !== h.hari) return { ok: false, detail: `hari_tidak_cocok:${h.day}|${h.mon}|${h.year}` };
  }
  return { ok: true };
}

/** Pemisah kalimat yang dipakai penjaga fakta: titik/tanda tanya/seru + spasi, atau baris baru. */
export const splitSentences = (text: string): string[] => text.split(/(?<=[.!?])\s+|\n+/).map((x) => x.trim()).filter(Boolean);

// ───────────────────────────── Tautan ─────────────────────────────
/** Ekstensi berkas yang bukan domain ("bukti.pdf"). */
const FILE_EXT = new Set(["pdf", "doc", "docx", "xls", "xlsx", "csv", "ppt", "pptx", "txt", "zip", "rar", "jpg", "jpeg", "png", "gif", "webp", "heic", "mp3", "mp4", "wav", "ogg", "mov", "json", "xml", "html"]);
/** TLD umum yang dikenali walau ditulis KAPITAL ("CONTOH.COM", "Trilogika.Id"); kapital campuran lain ("Silakan" pada "Baik.Silakan", "Psi" pada "S.Psi") bukan tautan. */
const COMMON_TLD_UPPER = new Set(["COM", "ID", "NET", "ORG", "CO", "IO", "ME", "LY", "APP", "LINK", "XYZ", "INFO", "BIZ", "MY", "SCH", "AC", "GO", "WEB", "SITE", "ONLINE", "STORE", "SHOP", "GLE", "EE"]);
const TLD_WORDS = "com|id|net|org|co|io|me|ly|app|link|xyz|info|biz|my|sch|ac|go|web|site|online|store|shop|gle|ee";
const DOMAINISH_RE = /(?<![\w@.-])((?:[a-z0-9][a-z0-9-]*\.)+)([a-z]{2,24}|[A-Z]{2,24}|[A-Z][a-z]{1,23})(?![\w-])/gi;

/**
 * Teks memuat tautan dalam bentuk APA PUN (G4I-04), tanpa daftar akhiran domain: skema `http(s)://`, `www.`, pola `nama.akhiran` (akhiran huruf ≥ 2: huruf kecil, KAPITAL, atau "Id/Com" pada TLD umum),
 * pemendek tautan (`bit.ly/x`, `forms.gle/x`, `linktr.ee/x`, `wa.me/x`, `t.me/x`), alamat IP, dan penyamaran: `[.]`, `(dot)`, `[dot]`, "trilogika dot id", "trilogika titik id", titik/ideograf lebar penuh (NFKC).
 * Bukan tautan: harga ("Rp1.999.000"), gelar ("S.Psi", "dr.Andi"), nomor/kode ("KPK-17.B", "B-1"), desimal ("2.5"), ekstensi berkas ("bukti.pdf"), dan kalimat tanpa spasi sesudah titik
 * ("Baik.Silakan": akhiran berawal huruf kapital campuran di luar TLD umum). Batas jujur (ADR-0039 §6): "Baik.terima kasih", "no.hp", "Node.js" ikut terbaca tautan (positif palsu → eskalasi).
 */
export function containsLinkLike(raw: string): boolean {
  const text = raw.normalize("NFKC").replace(/[。｡]/g, ".").replace(/\.{2,}|…/g, " ");
  if (/https?:\/\/|\bwww\./i.test(text)) return true;
  if (new RegExp(String.raw`\[\s*(?:\.|dot|titik)\s*\]|\(\s*(?:\.|dot|titik)\s*\)|\b(?:dot|titik)\s+(?:${TLD_WORDS})\b`, "i").test(text)) return true;
  if (/(?<![\d.])\b\d{1,3}(?:\.\d{1,3}){3}\b(?![\d.])/.test(text)) return true;
  for (const m of text.matchAll(DOMAINISH_RE)) {
    const tld = m[2]!;
    const lower = tld === tld.toLowerCase();
    const upper = tld === tld.toUpperCase();
    if (!lower && !upper && !COMMON_TLD_UPPER.has(tld.toUpperCase())) continue; // "Silakan", "Psi": kapital campuran bukan TLD umum
    if (upper && !lower && !COMMON_TLD_UPPER.has(tld)) continue;
    if (FILE_EXT.has(tld.toLowerCase())) continue;
    if (/^\d+(?:\.\d+)*\.$/.test(m[1]!)) continue; // angka murni ("2.5")
    return true;
  }
  return false;
}

// ───────────────────────────── Nominal ─────────────────────────────
const UNIT_WORDS: Record<string, number> = { nol: 0, satu: 1, dua: 2, tiga: 3, empat: 4, lima: 5, enam: 6, tujuh: 7, delapan: 8, sembilan: 9 };

/** Nilai dari deret kata bilangan Indonesia ("dua setengah juta", "lima ratus rb", "satu juta sembilan ratus ribu"); null bila bukan nominal. */
export function wordsToNumber(tokens: readonly string[]): number | null {
  let total = 0, sub = 0, pending: number | null = null, seen = false;
  const flush = () => { sub += pending ?? 0; pending = null; };
  for (const raw of tokens) {
    const t = raw.toLowerCase().replace(/^rb$/, "ribu").replace(/^jt$/, "juta");
    if (t in UNIT_WORDS) { pending = UNIT_WORDS[t]!; seen = true; }
    else if (t === "sepuluh") { sub += 10; seen = true; }
    else if (t === "sebelas") { sub += 11; seen = true; }
    else if (t === "seratus") { sub += 100; seen = true; }
    else if (t === "belas") { sub += (pending ?? 0) + 10; pending = null; seen = true; }
    else if (t === "puluh") { sub += (pending ?? 1) * 10; pending = null; seen = true; }
    else if (t === "ratus") { sub += (pending ?? 1) * 100; pending = null; seen = true; }
    else if (t === "setengah") { flush(); sub += 0.5; seen = true; }
    else if (t === "seribu" || t === "sejuta" || t === "semiliar" || t === "semilyar") { flush(); total += (sub || 1) * (t === "seribu" ? 1_000 : t === "sejuta" ? 1_000_000 : 1_000_000_000) ; sub = 0; seen = true; }
    else if (t === "ribu" || t === "juta" || t === "miliar" || t === "milyar") { flush(); total += (sub || 1) * (t === "ribu" ? 1_000 : t === "juta" ? 1_000_000 : 1_000_000_000); sub = 0; seen = true; }
    else return null;
  }
  if (!seen) return null;
  flush();
  return Math.round(total + sub);
}

export type MoneyMention = { raw: string; value: number | null; bentuk: "angka_polos" | "titik_ribuan" | "angka_satuan" | "kata" | "perkiraan" | "mata_uang" };

const NUM_WORD = "(?:nol|satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh|sebelas|belas|puluh|ratus|seratus|setengah)";
const WORDS_MONEY_RE = new RegExp(String.raw`\b(?:(?:${NUM_WORD}\s+){1,7}(?:ribu|rb|juta|jt|miliar|milyar)\w*\s*){1,3}|\bse(?:ribu|juta|miliar|milyar)\w*`, "gi");
const APPROX_RE = /\b(?:jutaan|ratusan\s+(?:ribu|juta)|puluhan\s+(?:ribu|juta)|ribuan\s+rupiah|miliaran)\b/gi;
const UNIT_RE = /(?<![\w.,])(\d+(?:[.,]\d+)?)(?:\s{0,2}(juta|jt|ribu|rb|miliar|milyar)|(m|k))(?:an)?(?![a-z0-9])/gi;
/** "2,5 M" / "750 K" / "750 k" dengan SPASI: M/K kapital atau k kecil saja (menghindari "5 m" = meter). */
const UNIT_SPACED_RE = /(?<![\w.,])(\d+(?:[.,]\d+)?)\s{1,2}(M|K|k)(?![A-Za-z0-9])/g;
const FOREIGN_RE = /(?:\$|US\$|€|£|\b(?:USD|EUR|SGD|AUD))\s?\d|(?<![\w.,])\d[\d.,]*\s*(?:dolar|dollar|euro|usd|eur|sgd)\b/gi;
/** Angka sesudah kata acuan standar/peraturan bukan uang ("ISO 22000", "SNI 01-2332", "Nomor 333", "Pasal 5000"). */
const REF_BEFORE_RE = /\b(?:iso|sni|skkni|nomor|no|pasal|kode|sk|permenkes|permen|pp|uu|iec|fssc|cxc|haccp|ayat|bab|halaman|hal|rev|revisi)\.?\s*(?:[A-Za-z]{1,6}\s*)?[:/-]?\s*$/i;
const afterReferenceWord = (t: string, idx: number) => REF_BEFORE_RE.test(t.slice(Math.max(0, idx - 18), idx));

const parseNumeric = (raw: string): number | null => {
  if (/^\d{1,3}(?:\.\d{3})+$/.test(raw)) return Number(raw.replace(/\./g, ""));
  if (/^\d+(?:[.,]\d+)?$/.test(raw)) return Number(raw.replace(",", "."));
  return null;
};

/**
 * Ungkapan nominal NON-"Rp" pada teks, dinormalisasi menjadi nilai (G4I-04): angka polos ≥ 5 digit atau 4 digit bukan tahun ("2500000"), titik/koma/spasi/apostrof ribuan tanpa "Rp"
 * ("1.999.000", "2,500,000", "2 500 000", "2'500'000"), angka + satuan ("2.5M", "2,5 jt", "2,5 M", "750 k", "1.5 juta", "2 jutaan"), kata bilangan ("dua setengah juta", "dua jt", "lima ratus rb", "sejuta"),
 * mata uang lain ("$150", "150 dolar") dan perkiraan ("jutaan", "ratusan ribu"). Angka sesudah kata acuan ("ISO 22000", "Nomor 333") dikecualikan. Angka berawalan "0" bukan nominal (awalan telepon).
 * Ungkapan berawalan "Rp" ditangani `maskAllowed` (harus persis sama dengan baris terpilih).
 */
export function moneyMentionsIn(raw: string): MoneyMention[] {
  const text = raw.normalize("NFKC")
    .replace(/(?<![\d.,])([1-9]\d{0,2})((?:[,'’]\d{3})+)(?!\d)/g, (_m, a: string, b: string) => a + b.replace(/[,'’]/g, ".")) // 2,500,000 / 2'500'000 → 2.500.000
    .replace(/(?<![\d.,])([1-9]\d{0,2})((?: \d{3}){2,})(?!\d)/g, (_m, a: string, b: string) => a + b.replace(/ /g, ".")); // 2 500 000 → 2.500.000 (≥ 2 kelompok; telepon berkelompok 4 digit tidak ikut)
  const out: MoneyMention[] = [];
  const consumed: [number, number][] = [];
  const free = (i: number, l: number) => !consumed.some(([a, b]) => i < b && i + l > a);
  const take = (m: RegExpMatchArray, mm: MoneyMention) => { if (free(m.index!, m[0].length)) { consumed.push([m.index!, m.index! + m[0].length]); out.push(mm); } };
  for (const m of text.matchAll(WORDS_MONEY_RE)) {
    const toks = m[0].toLowerCase().trim().replace(/(ribu|juta|miliar|milyar)\w+$/, "$1").split(/\s+/);
    take(m, { raw: m[0], value: wordsToNumber(toks), bentuk: "kata" });
  }
  for (const m of text.matchAll(UNIT_RE)) {
    const base = parseNumeric(m[1]!);
    const unit = (m[2] ?? m[3] ?? "").toLowerCase();
    const mult = /^(juta|jt|m)$/.test(unit) ? 1_000_000 : /^(ribu|rb|k)$/.test(unit) ? 1_000 : 1_000_000_000;
    take(m, { raw: m[0], value: base === null ? null : Math.round(base * mult), bentuk: "angka_satuan" });
  }
  for (const m of text.matchAll(UNIT_SPACED_RE)) {
    const base = parseNumeric(m[1]!);
    take(m, { raw: m[0], value: base === null ? null : Math.round(base * (m[2] === "M" ? 1_000_000 : 1_000)), bentuk: "angka_satuan" });
  }
  for (const m of text.matchAll(FOREIGN_RE)) take(m, { raw: m[0], value: null, bentuk: "mata_uang" });
  for (const m of text.matchAll(APPROX_RE)) take(m, { raw: m[0], value: null, bentuk: "perkiraan" }); // sesudah bentuk berangka/kata agar "dua jutaan" tetap bernilai
  for (const m of text.matchAll(/(?<![\w.,/-])(\d{1,3}(?:\.\d{3}){1,3})(?![\w]|[.,]\d)/g)) { if (!afterReferenceWord(text, m.index!)) take(m, { raw: m[0], value: parseNumeric(m[1]!), bentuk: "titik_ribuan" }); }
  for (const m of text.matchAll(/(?<![\w.,/:-])([1-9]\d{3,})(?![\w]|[.,/:-]\d)/g)) { // nominal tidak pernah diawali "0" (awalan telepon/kode); nomor telepon ditangani `data_pribadi`
    const n = Number(m[1]);
    if (m[1]!.length === 4 && n >= 1900 && n <= 2199) continue; // tahun
    if (afterReferenceWord(text, m.index!)) continue; // "ISO 22000", "Nomor 5000"
    take(m, { raw: m[0], value: n, bentuk: "angka_polos" });
  }
  return out;
}

/**
 * Klaim harga TANPA angka yang tidak boleh ditulis model (DAFTAR KATA TERTUTUP; sinonim di luar daftar tidak terdeteksi, ADR-0039 §6): "gratis", "bebas biaya/bayar/pungutan", "tanpa biaya/bayar/pembayaran/pungutan/dipungut biaya",
 * "tidak ada biaya/pungutan", "tidak dipungut biaya", "tidak memungut", "tidak berbayar", "tidak memerlukan biaya", "no cost/fee", "biaya nol", "murah", "termurah", "potongan" (kecuali potongan pajak/gaji: PPh, PPN, BPJS, …),
 * "disc", "hemat N%", "harga miring/spesial/khusus/istimewa". `diskon/promo/potongan harga/cashback/kuota terbatas` juga ditegakkan `PROMO_RE`.
 */
export const FREE_CLAIM_RE = /\b(?:(?<!bergizi\s)gratis+|gratisan|free|cuma-?cuma|bebas\s+(?:biaya|bayar|pungutan)|tanpa\s+(?:biaya|bayar|pembayaran(?!\s+tunai)|pungutan|dipungut(?:\s+biaya)?)|(?:tidak|tak|nggak|gak|ga)\s+(?:ada\s+(?:biaya|pungutan)|dipungut(?:\s+biaya)?|memungut|dikenakan\s+biaya|berbiaya|berbayar|(?:perlu|usah)\s+(?:bayar|biaya)|(?:memerlukan|membutuhkan)\s+biaya)|no\s?(?:cost|fee)|zero\s?cost|biaya(?:nya)?\s*:?\s*(?:nol|0(?!\d|[.,]\d))|nol\s+rupiah|murah|termurah|potongan(?!\s+(?:pph|ppn|pajak|gaji|bpjs|upah|lembur|jaminan))|disc(?:ount)?(?=\s*(?:\d|rp|%))|hemat\s+\d+\s?%|harga\s+(?:miring|spesial|khusus|istimewa))(?![\p{L}])/iu;

// ───────────────────────────── Tempat ─────────────────────────────
/** "kata" → "[Kk]ata": penanda tempat tidak peka huruf besar, tetapi NAMA sesudahnya wajib berawalan kapital (flag `i` akan membuat \p{Lu} ikut menerima huruf kecil). */
const anyCase = (w: string) => w.split("").map((ch) => (/\p{L}/u.test(ch) ? `[${ch.toUpperCase()}${ch.toLowerCase()}]` : ch.replace(/[.\\]/g, "\\$&"))).join("");
const alt = (ws: string[]) => `(?:${ws.map(anyCase).join("|")})`;
const NAME = String.raw`(\p{Lu}[\p{L}'’-]*(?:\s+(?:\p{Lu}[\p{L}'’-]*|\d{1,3}(?!\d))){0,2})`; // angka diizinkan di tengah nama ("SMA 1 Jakarta"); words() mengabaikannya
const VENUE_RE = new RegExp(String.raw`\b${alt(["hotel", "gedung", "aula", "auditorium", "kampus", "universitas", "politeknik", "balai", "wisma", "resort", "villa", "ballroom", "plaza", "mall", "menara", "tower", "stasiun", "bandara", "terminal", "jl", "jalan", "gang", "gg"])}\b\.?\s+(\p{Lu}[\p{L}'’-]*(?:\s+\p{Lu}[\p{L}'’-]*){0,3})`, "gu");
const PLACE_PREP_RE = new RegExp(String.raw`\b${alt(["di", "ke", "kota", "wilayah", "area", "daerah"])}\s+${NAME}`, "gu");
/** "Lokasi: X", "Lokasinya X", "Tempat adalah X": label tempat + nama berkapital (tanpa pemisah, "Tempat Uji Kompetensi" bukan klaim). */
const PLACE_LABEL_RE = new RegExp(String.raw`\b${alt(["lokasi", "tempat", "venue", "domisili", "kota"])}(?:\s+(?:[Pp]elaksanaan|[Pp]elatihan|[Dd]iklat|[Kk]egiatan))?(?:[Nn]ya\s+|\s*(?::|=|[Aa]dalah|[Yy]aitu)\s*)${NAME}`, "gu");
/** Lanjutan daftar sesudah nama tempat: ", Surabaya", "dan Medan", "/ Solo", "& Jakarta". */
const PLACE_TAIL_RE = new RegExp(String.raw`^\s*(?:(?:,|/|&)\s*|(?:[Dd]an|[Aa]tau|[Ss]erta|[Mm]aupun)\s+)(?:(?:[Dd]an|[Aa]tau|[Jj]uga)\s+)?${NAME}`, "u");
/** Kata kapital sesudah "di/ke/kota" yang BUKAN nama tempat pelaksanaan: platform, sapaan, nama lembaga, nama bulan/hari, kata umum. */
const NOT_A_PLACE = new Set([
  "zoom", "google", "meet", "gmeet", "whatsapp", "wa", "telegram", "youtube", "instagram", "ig", "tiktok", "facebook", "website", "web", "situs", "link", "email", "bapak", "ibu", "pak", "bu", "kami", "saya", "anda", "sini", "sana", "mana",
  "indonesia", "trilogika", "edutama", "bnsp", "lsp", "chelsea", "online", "offline", "hybrid", "daring", "luring",
  // singkatan/istilah umum yang lazim sesudah "di/ke" tetapi bukan tempat pelaksanaan (kalimat alur kartu: "sudah di HRD/SDM", "lewat HP", "di SPPG, hotel, atau restoran")
  "hrd", "sdm", "hr", "hp", "lms", "sppg", "mbg", "bumn", "bumd", "umkm", "smk", "sma", "smp", "pt", "cv", "asn", "pns", "lpk",
  "januari", "februari", "maret", "april", "mei", "juni", "juli", "agustus", "september", "oktober", "november", "desember", "senin", "selasa", "rabu", "kamis", "jumat", "sabtu", "minggu",
]);
/** Kata administratif yang tidak perlu ada pada sumber ("di Kota Solo" cocok dengan baris berkota Solo). */
const ADMIN_WORDS = new Set(["kota", "kabupaten", "kab", "provinsi", "wilayah", "area", "daerah"]);
const words = (s: string) => s.toLowerCase().match(/\p{L}[\p{L}'’-]*/gu) ?? [];

type PlaceClaim = { name: string; kind: "venue" | "label" | "prep" | "tail" | "paren"; /** kata depan (di/ke/kota/…), hanya untuk kind "prep" */ prep?: string; /** kata label (lokasi/tempat/venue/domisili/kota), hanya untuk kind "label" */ label?: string; /** posisi awal penanda tempat pada teks (−1 untuk lanjutan daftar/kurung: tidak pernah dinilai sebagai kota asal) */ start: number; /** sisa teks sesudah nama */ after: string };
const PAREN_RE = new RegExp(String.raw`^\s*\(\s*${NAME}\s*\)`, "u");

function placeClaims(text: string): PlaceClaim[] {
  const out: PlaceClaim[] = [];
  const keep = (c: PlaceClaim) => { const toks = words(c.name); if (toks.length > 0 && !toks.every((t) => NOT_A_PLACE.has(t) || ADMIN_WORDS.has(t))) out.push(c); };
  for (const m of text.matchAll(VENUE_RE)) keep({ name: m[1]!, kind: "venue", start: m.index!, after: text.slice(m.index! + m[0].length) });
  for (const m of text.matchAll(PLACE_LABEL_RE)) keep({ name: m[1]!, kind: "label", label: m[0].match(/^\p{L}+/u)![0].toLowerCase(), start: m.index!, after: text.slice(m.index! + m[0].length) });
  for (const m of text.matchAll(PLACE_PREP_RE)) {
    let rest = text.slice(m.index! + m[0].length);
    keep({ name: m[1]!, kind: "prep", prep: m[0].split(/\s+/)[0]!, start: m.index!, after: rest });
    const pr = PAREN_RE.exec(rest); // "di PT (Surabaya)": nama dalam kurung sesudah singkatan
    if (pr) keep({ name: pr[1]!, kind: "paren", start: -1, after: rest.slice(pr[0].length) });
    for (let i = 0; i < 6; i++) { // daftar lanjutan sesudah tempat pertama
      const t = PLACE_TAIL_RE.exec(rest);
      if (!t) break;
      rest = rest.slice(t[0].length);
      keep({ name: t[1]!, kind: "tail", start: -1, after: rest });
    }
  }
  return out;
}

/** Nama tempat/lokasi pelaksanaan yang dinyatakan teks: penanda tempat ("Hotel X", "Jl. X", "Stasiun X"), "di/ke/kota <Kapital>" (beserta daftar lanjutannya "di Bandung dan Surabaya" dan nama dalam kurung), dan "Lokasi: X". */
export function placeClaimsIn(text: string): string[] { return placeClaims(text).map((c) => c.name); }

const OFFICE_CUE_RE = /\b(?:kantor|alamat|sekretariat|kunjung\w*|berkunjung|mampir)\b/i;

/**
 * KOTA ASAL pelanggan (D-55, ADR-0044 §3). Kota yang diketik/diingat dari pelanggan BUKAN sumber sah lokasi pelaksanaan; ia hanya boleh muncul sebagai ASAL pelanggan, dan kode harus dapat MEMASTIKAN
 * peran itu dari bentuk kalimat. Konteks asal yang dikenali (selain itu = bukan asal ⇒ nama harus dari sumber resmi, kalau tidak ditahan):
 *   • label "Domisili: X" / "Domisilinya X";
 *   • "tinggal/berdomisili/domisili/menetap di X";
 *   • "dari/asal/berasal dari/tinggal di/berdomisili di Kota|Kabupaten|Wilayah|Daerah X" ("Pak Andi dari Kota Surabaya").
 * DAN anak kalimat (dipisah koma/titik koma/titik dua/tanda pisah) yang memuat sebutan itu TIDAK memuat kata pelaksanaan (pelatihan, kelas, jadwal, lokasi, dimulai, offline, …): "Kelas untuk Bapak dari
 * Kota Surabaya dimulai …" ditahan. "Bapak di Surabaya ya?" dan "Pelatihan di Surabaya" bukan konteks asal. Lanjutan daftar ("di Bandung dan Surabaya") dan nama dalam kurung tidak pernah dianggap asal.
 * ("dari Surabaya" tanpa kata "Kota" bukan klaim tempat sama sekali, jadi sapaan "Bapak Andi dari Surabaya" tidak dinilai.)
 */
const ORIGIN_BEFORE_DI_RE = /\b(?:tinggal|berdomisili|domisili|menetap)\s*$/i;
const ORIGIN_BEFORE_ADMIN_RE = /\b(?:dari|asal|asalnya|berasal\s+dari|(?:tinggal|berdomisili|domisili|menetap)\s+di)\s*$/i;
const EXEC_CUE_RE = /\b(?:pelatihan\w*|kelas\w*|diklat\w*|ujian\w*|uji|asesmen\w*|kegiatan\w*|pelaksanaan\w*|dilaksanakan|diadakan|diselenggarakan|berlangsung|digelar|jadwal\w*|batch\w*|gelombang|tatap\s+muka|offline|luring|lokasi\w*|tempat(?!\s+tinggal)\w*|venue|dimulai|mulai|dibuka|buka|tersedia|sesi|training|workshop|sertifikasi|program\w*|pendaftaran\w*|daftar|mendaftar)\b/i;
const clauseAround = (sentence: string, idx: number): string => {
  const seps = /[,;:]|\s[-–—]\s/g;
  let from = 0, to = sentence.length;
  for (const m of sentence.matchAll(seps)) { if (m.index! < idx) from = m.index! + m[0].length; else { to = m.index!; break; } }
  return sentence.slice(from, to);
};
function isOriginContext(sentence: string, c: PlaceClaim): boolean {
  if (c.start < 0) return false;
  let origin = false;
  if (c.kind === "label") origin = (c.label ?? "").startsWith("domisili");
  else if (c.kind === "prep") {
    const before = sentence.slice(0, c.start);
    const prep = (c.prep ?? "").toLowerCase();
    if (prep === "di") origin = ORIGIN_BEFORE_DI_RE.test(before);
    else if (prep === "kota" || prep === "wilayah" || prep === "daerah" || prep === "area") origin = ORIGIN_BEFORE_ADMIN_RE.test(before);
  }
  return origin && !EXEC_CUE_RE.test(clauseAround(sentence, c.start));
}

/**
 * Setiap nama tempat pada teks harus tersusun dari kata yang ada pada `allowedTexts` (kota/metode/lokasi ujian/program/skema baris terpilih, lokasi dan nama kartu). Sejak D-55 (ADR-0044) ketikan pelanggan
 * TIDAK lagi termasuk di sini: `originTexts` (kota asal pelanggan dari memori + ketikan pelanggan) hanya sah bila sebutan itu berada dalam konteks ASAL yang dapat dipastikan (`isOriginContext`).
 * `officeTexts` (alamat kantor resmi) hanya sah untuk KALIMAT yang membicarakan kantor/alamat; untuk lokasi PELAKSANAAN pelatihan, kota kantor tidak otomatis sah.
 * `referenceTexts` (teks Kartu Program yang dibahas): frasa BERKATA JAMAK sesudah kata depan yang tertulis persis di sana dengan kata depan yang sama ("di Lembaga Pelatihan Kerja", "ke Alamat Peserta")
 * adalah istilah kartu, bukan tempat — kecuali nama itu masih disambung kata berkapital lain di teks model ("… Lembaga Pelatihan Kerja Surabaya"); nama SATU kata (kota) tetap harus berasal dari sumber di atas.
 */
export function checkPlaceClaims(text: string, allowedTexts: readonly (string | null | undefined)[], officeTexts: readonly (string | null | undefined)[] = [], referenceTexts: readonly (string | null | undefined)[] = [], originTexts: readonly (string | null | undefined)[] = []): FactCheck {
  const base = new Set(allowedTexts.flatMap((t) => (t ? words(t) : [])));
  const office = new Set(officeTexts.flatMap((t) => (t ? words(t) : [])));
  const origin = new Set(originTexts.flatMap((t) => (t ? words(t) : [])));
  const reference = referenceTexts.filter((t): t is string => !!t);
  for (const sentence of splitSentences(text)) {
    const allowed = OFFICE_CUE_RE.test(sentence) ? new Set([...base, ...office]) : base;
    for (const claim of placeClaims(sentence)) {
      const toks = words(claim.name).filter((t) => !NOT_A_PLACE.has(t) && !ADMIN_WORDS.has(t));
      if (toks.length === 0) continue;
      if (toks.every((t) => allowed.has(t))) continue;
      if (origin.size > 0 && toks.every((t) => allowed.has(t) || origin.has(t)) && isOriginContext(sentence, claim)) continue; // D-55: kota asal pelanggan, hanya dalam konteks asal yang dapat dipastikan
      if (claim.kind === "prep" && toks.length >= 2 && !/^\s+\p{Lu}/u.test(claim.after)) {
        const phrase = new RegExp(String.raw`\b${claim.prep!.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\s+${claim.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "i");
        if (reference.some((r) => phrase.test(r))) continue; // istilah kartu berkata jamak
      }
      return { ok: false, detail: "tempat" };
    }
  }
  return { ok: true };
}

// ───────────────────────────── Status pendaftaran ─────────────────────────────
/**
 * Bentuk yang BUKAN pernyataan "sedang dibuka": belum/tidak/akan/segera/kapan dibuka ("Pendaftaran batch berikutnya akan dibuka …", "belum dibuka"), dan penyangkalan status
 * ("tidak aktif", "tidak tersedia", "sudah tidak ada", "tidak bisa daftar"). Dibuang sebelum pola di bawah dinilai.
 */
const REG_NOT_OPEN_RE = /\b(?:belum|tidak|tak|nggak|gak|ga|akan|bakal|segera|nanti|kapan)\s+(?:lagi\s+|kembali\s+|segera\s+)?(?:(?:di|ter)?buka|berlangsung|berjalan|aktif|open|tersedia|tersisa|ada|cukup|bisa|dapat|boleh|menerima)\b/giu;
const REG_TOK = String.raw`[\p{L}\p{N}/'’-]+`;
const REG_NOUN = String.raw`(?:pendaftaran|registrasi|pendaftar|batch|gelombang|kuota|kursi|slot|seat)(?:nya)?`;
/**
 * Pernyataan bahwa pendaftaran SEDANG terbuka (G4R-02; D-55; ADR-0044 §4). DAFTAR TERTUTUP; sinonim di luar daftar tidak terdeteksi (batas jujur ADR-0044 §6):
 *   "masih dibuka/buka/terbuka", "pendaftaran/registrasi/batch/gelombang/kuota … dibuka", "pendaftaran … masih/sudah/sedang/kembali buka", "pendaftaran … berlangsung/berjalan/terbuka/aktif/open",
 *   "belum ditutup/tutup", "masih bisa/dapat/boleh daftar/mendaftar/ikut/bergabung/registrasi", "masih/sedang menerima pendaftaran/peserta", "masih ada/tersedia/tersisa kuota/kursi/slot/tempat",
 *   "kuota/kursi/slot … masih ada/tersedia/tersisa", "silakan/ayo/yuk/segera (langsung) daftar/mendaftar", "open registration".
 * BUKAN pernyataan buka: "sudah ditutup", "belum dibuka", "akan dibuka", "jadwal berikutnya belum tersedia". Status buka/tutup DIHITUNG KODE (waktu server, `bolehDitawarkan`), bukan dari teks ini.
 */
const REG_OPEN_RE = new RegExp([
  String.raw`\bmasih\s+(?:di|ter)?buka\b`,
  String.raw`\b${REG_NOUN}\s+(?:${REG_TOK}\s+){0,4}?dibuka\b`,
  String.raw`\b${REG_NOUN}\s+(?:${REG_TOK}\s+){0,4}?(?:masih|sudah|sedang|telah|tetap|kembali)\s+(?:di|ter)?buka\b`,
  String.raw`\b(?:pendaftaran|registrasi)(?:nya)?\s+(?:${REG_TOK}\s+){0,4}?(?:(?:masih|sedang|tetap|sudah)\s+)?(?:berlangsung|berjalan|terbuka|aktif|open)\b`,
  String.raw`\bbelum\s+(?:di)?tutup\b`,
  String.raw`\b(?:masih|tetap)\s+(?:bisa|dapat|boleh|sempat)\s+(?:${REG_TOK}\s+){0,2}?(?:daftar|mendaftar|didaftarkan|mendaftarkan|ikut|mengikuti|bergabung|gabung|registrasi|join)\b`,
  String.raw`\b(?:masih|sedang|tetap)\s+menerima\s+(?:pendaftar\w*|peserta)\b`,
  String.raw`\b(?:masih|tetap)\s+(?:ada|tersedia|tersisa|terbuka)\s+(?:${REG_TOK}\s+){0,2}?(?:kuota|kursi|slot|tempat|seat)\b`,
  String.raw`\b(?:kuota|kursi|slot|seat)(?:nya)?\s+(?:${REG_TOK}\s+){0,2}?(?:masih\s+)?(?:ada|tersedia|tersisa|terbuka|cukup)\b`,
  String.raw`\b(?:silakan|silahkan|ayo|yuk|mari|segera)\s+(?:langsung\s+|segera\s+)?(?:daftar|mendaftar|registrasi)\b`,
  String.raw`\bopen\s+(?:registration|regist\w*|pendaftaran)\b|\bregistration\s+(?:is\s+)?open\b`,
].join("|"), "iu");

export function containsRegistrationOpenClaim(raw: string): boolean {
  const text = raw.normalize("NFKC").replace(/\s+/g, " ").replace(REG_NOT_OPEN_RE, " ");
  return REG_OPEN_RE.test(text);
}

// ───────────────────────────── Kode batch pada pernyataan buka (P104-1) ─────────────────────────────
/** Kata label yang lazim mendahului kode batch ("batch B-1", "gelombang 2"). */
const BATCH_LABEL = String.raw`(?:batch|gelombang|angkatan|kloter|periode|kelas)`;
/** Kata penutupan yang MENANDAI kode batch yang disebut justru sudah tutup ("B-1 sudah ditutup", "tutup untuk batch B-1"). */
const CLOSED_WORD = String.raw`(?:ditutup|tutup|penuh|berakhir|selesai|habis|usai|lewat|terlewat|kedaluwarsa|kadaluarsa|dihentikan)`;
const CLOSED_AFTER_RE = new RegExp(String.raw`^[\s,:;()-]*(?:sudah\s+|telah\s+|sdh\s+|kini\s+)?${CLOSED_WORD}\b`, "iu");
const CLOSED_BEFORE_RE = new RegExp(String.raw`\b${CLOSED_WORD}\s+(?:untuk\s+|pada\s+|di\s+)?(?:${BATCH_LABEL}\s+)?(?:ke[\s-]*)?$`, "iu");
const escapeRx = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Pola yang mengenali SATU kode batch pada teks bebas: huruf/angka kode dicocokkan tanpa membedakan huruf besar/kecil dan dengan pemisah longgar ("B-1" = "B1" = "B 1" = "b.1"), dibatasi
 * tepi kata ("B-1" tidak cocok dengan "B-10"). Kode yang HANYA angka atau HANYA huruf ("22", "Maret") terlalu umum untuk dikenali tanpa petunjuk: harus didahului kata label ("batch 22").
 * Null bila kode tidak memuat huruf/angka.
 */
function batchCodeRe(code: string): RegExp | null {
  const toks = code.normalize("NFKC").match(/\p{L}+|\p{N}+/gu);
  if (!toks || toks.length === 0) return null;
  const body = toks.map(escapeRx).join(String.raw`[\s._/-]{0,2}`);
  const distinctive = toks.some((t) => /^\p{L}+$/u.test(t)) && toks.some((t) => /^\p{N}+$/u.test(t));
  const label = distinctive ? "" : String.raw`${BATCH_LABEL}(?:\s+ke)?[\s-]*`;
  return new RegExp(String.raw`(?<![\p{L}\p{N}])${label}${body}(?![\p{L}\p{N}])`, "giu");
}

/**
 * P104-1 (audit PR #104; D-55): kode batch (dari `codes`) yang DISEBUT pada kalimat yang berisi pernyataan pendaftaran masih dibuka (`containsRegistrationOpenClaim`), kecuali bila sebutan itu jelas
 * menyatakan batch tersebut tutup ("B-1 sudah ditutup", "pendaftaran ditutup untuk batch B-1"). Dinilai PER KALIMAT: "Batch B-1 sudah ditutup. Batch B-2 masih dibuka." tidak menyinggung B-1.
 * Dipakai dua arah oleh `decideReply`: `codes` = kode batch program itu yang TIDAK boleh ditawarkan (sebutan ⇒ tahan), dan = kode batch yang boleh ditawarkan (sebutan ⇒ dibawa ke titik komit
 * untuk dihitung ulang). Heuristik; batasnya di ADR-0044 §6 dan §10.
 */
export function openClaimBatchMentions(raw: string, codes: readonly string[]): string[] {
  const sentences = splitSentences(raw.normalize("NFKC").replace(/[ \t]+/g, " ")).filter(containsRegistrationOpenClaim);
  if (sentences.length === 0) return [];
  const found: string[] = [];
  for (const code of codes) {
    const re = batchCodeRe(code);
    if (!re) continue;
    const hit = sentences.some((s) => [...s.matchAll(re)].some((m) => {
      const at = m.index ?? 0;
      return !CLOSED_AFTER_RE.test(s.slice(at + m[0].length)) && !CLOSED_BEFORE_RE.test(s.slice(Math.max(0, at - 48), at));
    }));
    if (hit && !found.includes(code)) found.push(code);
  }
  return found;
}

// ───────────────────────────── Persyaratan ─────────────────────────────
const REQ_WORD_RE = /\b(?:syarat|persyaratan|prasyarat|disyaratkan|dipersyaratkan)\w*\b/i;
const REQ_PREDICATE_RE = /\b(?:adalah|ialah|yaitu|yakni|hanya|cukup|meliputi|berupa|terdiri|minimal|wajib|harus|perlu|dibutuhkan|diperlukan|diminta|tidak\s+ada|tanpa)\b|:\s*\S/i;
/** Anak kalimat relatif pada kalimat PENGANTAR ("persyaratan yang perlu disiapkan", "yang harus dipenuhi"): bukan isi persyaratan. */
/** Frasa pengantar tanpa isi ("Berikut adalah persyaratan…", "…adalah sebagai berikut:"): "adalah" di sini bukan predikat isi. */
const REQ_INTRO_RE = /\b(?:berikut\s+adalah|(?:adalah|ialah)\s+(?:sebagai\s+)?berikut(?:\s+ini)?|sebagai\s+berikut)\b/gi;
/** Sisa kalimat yang memuat pemisah ISI ("…terpenuhi, yaitu KTP", "(KTP dan ijazah)", ": …"): pelucutan klausa di bawah TIDAK dilakukan bila isi menyusul. */
const NO_CONTENT_AFTER = String.raw`(?![^.!?]*(?::|\b(?:yaitu|yakni|adalah|ialah|hanya|berupa|meliputi|terdiri|seperti)\b|[(]))`;
/** Klausa pemenuhan ("jika seluruh persyaratan terpenuhi saat audit"): bukan isi persyaratan, kecuali isinya disebut sesudahnya. */
const REQ_FULFIL_RE = new RegExp(String.raw`\b(?:jika|apabila|bila|kalau|setelah)\s+(?:seluruh\s+|semua\s+)?(?:persyaratan|syarat)\w*\s+(?:sudah\s+|telah\s+)?(?:terpenuhi|dipenuhi)\b${NO_CONTENT_AFTER}`, "gi");
/**
 * Permintaan DATA kepada pelanggan, bukan klaim isi persyaratan: "kami perlu tahu/memeriksa pengalaman Bapak/Ibu", "kami butuh data pendidikan Bapak/Ibu", "kami perlu pengalaman Bapak/Ibu dulu",
 * "cek kesesuaian pengalaman Bapak/Ibu dengan persyaratan", "kami cek pengalaman Bapak/Ibu terhadap persyaratan" (yang terakhir hanya bila isi persyaratan TIDAK menyusul). "Peserta perlu data KTP" (subjek bukan kami) tetap klaim.
 */
const REQ_DATA_REQUEST_RE = new RegExp([
  String.raw`\b(?:perlu|butuh|membutuhkan|ingin|mau)\s+(?:tahu|mengetahui|mengecek|cek|memeriksa|melihat|memastikan|memahami|mencatat|menanyakan)\b`,
  String.raw`\b(?:kami|saya|kita|admin|tim)\s+(?:\p{L}+\s+){0,2}(?:perlu|butuh|membutuhkan|ingin|mau)\s+(?:data|informasi)\b`,
  String.raw`\b(?:kami|saya|kita|admin|tim)\s+(?:\p{L}+\s+){0,2}(?:perlu|butuh|membutuhkan)\s+(?:[\p{L}/]+\s+){0,4}(?:bapak/ibu|anda|bapak|ibu)\b`,
  String.raw`\bkesesuaian\s+(?:[\p{L}/]+\s+){1,5}dengan\s+(?:persyaratan|syarat)\w*${NO_CONTENT_AFTER}`,
  String.raw`\b(?:cek|periksa|mengecek|memeriksa|mencocokkan|verifikasi|memverifikasi|menilai|memastikan)\s+(?:[\p{L}/]+\s+){0,6}?(?:terhadap|dengan|sesuai(?:\s+dengan)?)\s+(?:persyaratan|syarat)\w*${NO_CONTENT_AFTER}`,
].join("|"), "giu");
const REQ_RELATIVE_RE = /\byang\s+(?:perlu|harus|wajib|mesti|diminta|dibutuhkan|diperlukan|dipersyaratkan)(?:\s+(?:dipenuhi|disiapkan|dibawa|dilengkapi|diketahui|dicek|diperhatikan|dilampirkan))?\b/gi;
/** Dokumen/kualifikasi yang lazim menjadi isi persyaratan. */
const DOC = String.raw`(?:ktp|kk|npwp|sim(?:\s*[a-c])?|skck|ijazah|transkrip|sertifikat|slhs|nib|fotokopi|pas\s?foto|surat\s+(?:keterangan|pengantar|izin|tugas)|sd|smp|sma|smk|d[1-4]|s[1-3]|usia|umur|berusia|berumur|pengalaman|berpengalaman|pendidikan|sehat|vaksin|(?:sudah|telah)\s+bekerja|bekerja\s+(?:minimal|min\.?))`;
const REQ_DOC_RE = new RegExp(String.raw`\b${DOC}\b`, "i");
const NEED = String.raw`(?:wajib|diwajibkan|harus|mesti|perlu|memerlukan|membutuhkan|butuh|dibutuhkan|diperlukan|dipersyaratkan|bawa|membawa|siapkan|menyiapkan|lampirkan|melampirkan|sertakan|menyertakan|cukup)`;
const REQ_CONTENT_RE = new RegExp([
  String.raw`\b${NEED}\b\s*:?\s*(?:[\p{L}/]+\s+){0,3}${DOC}\b`,                               // "wajib memiliki KTP", "bawa KTP", "perlu pengalaman 2 tahun", "tidak perlu pengalaman"
  String.raw`\b${DOC}\b\s+(?:[\p{L}/]+\s+){0,3}${NEED}\b`,                               // "KTP wajib dibawa", "KTP dan ijazah diperlukan"
  String.raw`\b(?:minimal|min\.?|paling\s+(?:rendah|sedikit))\s+(?:berusia|berumur|${DOC}|\d+\s*(?:tahun|th)\b)`, // "minimal S1", "minimal 21 tahun", "minimal berusia 21" ("minimal 1 bulan" = durasi, bukan syarat peserta)
  String.raw`\b(?:minimal|min\.?|paling\s+(?:rendah|sedikit))\s+\d+\s*bulan\s+(?:pengalaman|berpengalaman|bekerja|kerja)`, // "minimal 6 bulan pengalaman"
  String.raw`\byang\s+(?:perlu|harus|wajib|mesti|diminta|dibutuhkan|diperlukan|dipersyaratkan)(?:\s+di\p{L}+)?\s*:\s*\S`, // "yang wajib dibawa: KTP", "yang perlu disiapkan: KTP dan ijazah"
  String.raw`\b(?:usia|umur|pengalaman|pendidikan|ijazah)\s+(?:minimal|min\.?|maksimal|paling\s+(?:rendah|sedikit|tinggi))\b`, // "usia minimal 21 tahun", "ijazah minimal SMA"
  String.raw`\blulusan\s+(?:SD|SMP|SMA|SMK|D[1-4]|S[1-3])\b`,
  String.raw`\bterbuka\s+untuk\s+(?:umum|semua|siapa\s+saja)\b`,
].join("|"), "iu");
/** Kata tanya yang MEMBUKA anak kalimat PERTANYAAN ("Apakah Bapak/Ibu sudah memiliki KTP, …"; sampai dua kata sebelum kata tanya): anak kalimat itu tidak dinilai. Kata tanya di tengah ("…berapa pun usianya, siap?") tidak membebaskan pernyataan. */
const QUESTION_MARK_RE = /^\s*(?:\p{L}+\s+){0,2}(?:apakah|adakah|bagaimana|berapa|kapan|siapa|mengapa|kenapa|\p{L}+kah)\b/iu;
/** Konfirmasi singkat D-48 tanpa "apakah" ("Sudah bawa KTP, Pak?", "Bapak/Ibu sudah menyiapkan ijazah SMA, atau belum?"): dibuka sudah/belum/pernah/masih/bisa/dapat dan tanpa penanda isi. */
const CONFIRM_OPEN_RE = /^\s*(?:(?:bapak\/ibu|bapak|ibu|anda)\s+)?(?:sudah|belum|pernah|masih|bisa|dapat)\b/i;
const CONTENT_MARK_RE = /\b(?:minimal|maksimal|wajib|harus|adalah|hanya|yaitu|yakni|berupa|meliputi)\b|:|\byang\s+(?:sudah|belum)\b/i;

const isRequirementClaim = (clause: string): boolean => {
  const c = clause.replace(REQ_RELATIVE_RE, " ").replace(REQ_INTRO_RE, " ").replace(REQ_FULFIL_RE, " ").replace(REQ_DATA_REQUEST_RE, " "); // pengantar/klausa pemenuhan/permintaan data bukan klaim; isinya (sesudah ":") tetap dinilai
  const forPredicate = c.replace(/\b((?:syarat|persyaratan|prasyarat)\w*)\s+(?:wajib|minimal|cukup)\b/gi, "$1"); // "persyaratan wajib/minimal", "persyaratannya cukup mudah": pengubah, bukan predikat isi
  if (REQ_WORD_RE.test(c) && (REQ_PREDICATE_RE.test(forPredicate) || REQ_DOC_RE.test(c))) return true;
  return REQ_CONTENT_RE.test(clause.replace(REQ_DATA_REQUEST_RE, " ").replace(REQ_FULFIL_RE, " "));
};

/**
 * Teks memuat KLAIM persyaratan tulisan model (G4I-03): kalimat (juga anak kalimat sebelum pertanyaan penutup) yang memuat kata syarat/persyaratan bersama predikat ("hanya", "adalah", ":" berisi, …) ATAU
 * dokumen/kualifikasi ("KTP", "ijazah", "SMA", "usia", "pengalaman") — atau ungkapan isi persyaratan tanpa kata "syarat" ("bawa KTP", "minimal S1", "usia minimal 21 tahun", "tidak perlu pengalaman").
 * Persyaratan resmi hanya disisipkan KODE dari Kartu Program (`sertakan_persyaratan`). Kalimat PENGANTAR tanpa isi ("Berikut persyaratan programnya.", "…persyaratan yang perlu disiapkan:") dan
 * kalimat tanya KONFIRMASI D-48 ("Apakah Bapak/Ibu sudah memiliki KTP?") lolos; baris baru dilipat menjadi spasi agar "Persyaratan:\n- KTP" tetap terbaca satu klaim.
 */
export function containsRequirementClaim(text: string): boolean {
  const flat = text.replace(/\s*\n+\s*/g, " ");
  for (const sentence of flat.split(/(?<=[.!?])\s+/)) {
    const s = sentence.trim();
    if (!s) continue;
    if (s.endsWith("?")) {
      const clauses = s.slice(0, -1).split(/[,;]|\s[-–—]\s/);
      for (const c of clauses.slice(0, -1)) if (!QUESTION_MARK_RE.test(c) && !(CONFIRM_OPEN_RE.test(c) && !CONTENT_MARK_RE.test(c)) && isRequirementClaim(c)) return true; // pernyataan di depan pertanyaan penutup
      continue; // klausa penutup (inti pertanyaan) tidak dinilai
    }
    if (isRequirementClaim(s)) return true;
  }
  return false;
}
