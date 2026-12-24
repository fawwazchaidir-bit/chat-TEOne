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

/** Pola "d[–d] bulan [yyyy]" (bulan penuh/singkatan). Dipakai bersama untuk mengambil kunci DAN menutup (mask) rentang yang sudah dihitung. */
const TEXT_DATE_RE = () => new RegExp(`(?<![\\d])(\\d{1,2})(?:\\s*${SEP}\\s*(\\d{1,2}))?\\s+(${MONTH_ALT})(?![a-z])\\.?(?:\\s+(\\d{4}))?`, "gi");
const ISO_DATE_RE = () => /(?<!\d)(\d{4})-(\d{2})-(\d{2})(?!\d)/g;
/** Numerik hari-dulu: 16/12/2026, 16-12-2026, 16.12.2026. */
const NUM_DATE_RE = () => /(?<![\d.,])(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?![\d])/g;

/**
 * Tanggal yang disebut, sebagai kunci "hari|bulan3" (tiap ujung rentang dihitung) dan "hari|bulan3|tahun" bila tahun ada. Bentuk ISO 2027-01-12 dan numerik 12/01/2027 ikut.
 * (Dipindahkan dari `ai-testset/fabrication.ts`; perilaku bentuk lama TIDAK berubah.)
 */
export function datesIn(text: string): string[] {
  const out = new Set<string>();
  const add = (d: number, mon: string, y?: string) => { out.add(`${d}|${mon}`); if (y) out.add(`${d}|${mon}|${y}`); };
  for (const m of text.matchAll(TEXT_DATE_RE())) {
    const mon = MONTHS[m[3]!.toLowerCase()];
    if (!mon) continue;
    add(Number(m[1]), mon, m[4]);
    if (m[2]) add(Number(m[2]), mon, m[4]);
  }
  for (const m of text.matchAll(ISO_DATE_RE())) {
    const mi = Number(m[2]) - 1;
    if (mi >= 0 && mi < 12) add(Number(m[3]), MONTH_NUM[mi]!, m[1]);
  }
  for (const m of text.matchAll(NUM_DATE_RE())) {
    const d = Number(m[1]), mi = Number(m[2]) - 1;
    if (mi >= 0 && mi < 12 && d >= 1 && d <= 31) add(d, MONTH_NUM[mi]!, m[3]);
  }
  return [...out];
}

export type DateClaims = {
  /** kunci penuh "d|mon" / "d|mon|yyyy" (sama dengan `datesIn`) */
  full: string[];
  /** "tanggal 5", "tgl 17-19" (hanya hari) */
  harian: number[];
  /** nama bulan tanpa hari ("bulan Maret", "awal Maret", "Maret") */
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
  mask(TEXT_DATE_RE()); mask(ISO_DATE_RE()); mask(NUM_DATE_RE());
  // 2) hanya hari: "tanggal 5", "tgl. 17-19"
  const harian: number[] = [];
  for (const m of [...masked.matchAll(new RegExp(String.raw`\b(?:tanggal|tgl)\.?\s*(\d{1,2})(?:\s*${SEP}\s*(\d{1,2}))?(?!\d)`, "gi"))]) {
    harian.push(Number(m[1])); if (m[2]) harian.push(Number(m[2]));
    masked = blank(masked, m.index!, m[0].length);
  }
  // 3) bulan + tahun, lalu bulan saja, lalu tahun telanjang
  const bulanTahun: string[] = [];
  for (const m of [...masked.matchAll(new RegExp(`\\b(${MONTH_FULL})\\s+(\\d{4})\\b`, "gi"))]) {
    bulanTahun.push(`${MONTHS[m[1]!.toLowerCase()]}|${m[2]}`);
    masked = blank(masked, m.index!, m[0].length);
  }
  const bulan: string[] = [];
  for (const m of [...masked.matchAll(new RegExp(`\\b(${MONTH_FULL})\\b`, "gi"))]) { bulan.push(MONTHS[m[1]!.toLowerCase()]!); masked = blank(masked, m.index!, m[0].length); }
  const tahun: string[] = [];
  for (const m of masked.matchAll(/(?<![\d.,/-])\b(20\d{2})\b(?![.,/-]?\d)/g)) tahun.push(m[1]!);
  return { full, harian, bulan, bulanTahun, tahun, hariTanggal };
}

export type DateFacts = { full: Set<string>; days: Set<number>; months: Set<string>; years: Set<string> };

/** Fakta tanggal yang SAH dari sekumpulan teks sumber (kolom jadwal terpilih; pesan pelanggan sendiri). */
export function dateFactsFrom(sources: readonly (string | null | undefined)[]): DateFacts {
  const f: DateFacts = { full: new Set(), days: new Set(), months: new Set(), years: new Set() };
  for (const s of sources) {
    if (!s) continue;
    const c = dateClaimsIn(s);
    for (const k of c.full) {
      f.full.add(k);
      const [d, mon, y] = k.split("|");
      f.days.add(Number(d)); f.months.add(mon!); if (y) f.years.add(y);
    }
    for (const d of c.harian) f.days.add(d);
    for (const m of c.bulan) f.months.add(m);
    for (const bt of c.bulanTahun) { const [m, y] = bt.split("|"); f.months.add(m!); f.years.add(y!); }
    for (const y of c.tahun) f.years.add(y);
  }
  return f;
}

export type FactCheck = { ok: true } | { ok: false; detail: string };

/**
 * Setiap ungkapan tanggal di `text` harus cocok dengan `facts`. Aturan (dokumen ADR-0039 §3.1):
 *  • tanggal penuh tanpa tahun: harus ada sebagai hari+bulan pada sumber; dengan tahun: harus ada persis, ATAU sumber memuat hari+bulan itu tanpa tahun dan tahun tersebut sah dari tanggal sumber lain;
 *  • "tanggal N": N harus hari pada sumber; bulan saja ("bulan Maret", "awal Maret"): bulan harus ada pada sumber; "Maret 2027": bulan dan tahun harus ada pada sumber; tahun telanjang 2000–2099 harus ada pada sumber;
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
  for (const bt of c.bulanTahun) { const [m, y] = bt.split("|"); if (!facts.months.has(m!) || !facts.years.has(y!)) return { ok: false, detail: `bulan_tahun:${bt}` }; }
  for (const y of c.tahun) if (!facts.years.has(y)) return { ok: false, detail: `tahun:${y}` };
  for (const h of c.hariTanggal) {
    const dow = new Date(Date.UTC(Number(h.year), MONTH_NUM.indexOf(h.mon), h.day)).getUTCDay();
    if (dow !== h.hari) return { ok: false, detail: `hari_tidak_cocok:${h.day}|${h.mon}|${h.year}` };
  }
  return { ok: true };
}

// ───────────────────────────── Tautan ─────────────────────────────
/** Ekstensi berkas yang bukan domain ("bukti.pdf"). */
const FILE_EXT = new Set(["pdf", "doc", "docx", "xls", "xlsx", "csv", "ppt", "pptx", "txt", "zip", "rar", "jpg", "jpeg", "png", "gif", "webp", "heic", "mp3", "mp4", "wav", "ogg", "mov", "json", "xml", "html"]);
/** TLD umum yang dikenali walau ditulis KAPITAL ("CONTOH.COM"); huruf kapital campuran ("Silakan" pada "Baik.Silakan", "Psi" pada "S.Psi") bukan tautan. */
const COMMON_TLD_UPPER = new Set(["COM", "ID", "NET", "ORG", "CO", "IO", "ME", "LY", "APP", "LINK", "XYZ", "INFO", "BIZ", "MY", "SCH", "AC", "GO", "WEB", "SITE", "ONLINE", "STORE", "SHOP", "GLE", "EE"]);
const DOMAINISH_RE = /(?<![\w@.-])((?:[a-z0-9][a-z0-9-]*\.)+)([a-z]{2,24}|[A-Z]{2,24})(?![\w-])/gi;

/**
 * Teks memuat tautan dalam bentuk APA PUN (G4I-04), tanpa daftar akhiran domain: skema `http(s)://`, `www.`, pola `nama.akhiran` (akhiran huruf ≥ 2, huruf kecil atau KAPITAL
 * umum), pemendek tautan (`bit.ly/x`, `forms.gle/x`, `linktr.ee/x`, `wa.me/x`, `t.me/x`), alamat IP, dan penyamaran `[.]` / `(dot)`.
 * Bukan tautan: harga ("Rp1.999.000"), gelar ("S.Psi", "dr.Andi"), nomor/kode ("KPK-17.B", "B-1"), desimal ("2.5"), ekstensi berkas ("bukti.pdf"), dan kalimat tanpa spasi sesudah titik
 * ("Baik.Silakan": akhiran berawal huruf kapital campuran).
 */
export function containsLinkLike(text: string): boolean {
  if (/https?:\/\/|\bwww\./i.test(text)) return true;
  if (/\[\s*\.\s*\]|\(\s*dot\s*\)|\bdot\s+(?:com|id|net|org|co|io|me)\b/i.test(text)) return true;
  if (/(?<![\d.])\b\d{1,3}(?:\.\d{1,3}){3}\b(?![\d.])/.test(text)) return true;
  for (const m of text.matchAll(DOMAINISH_RE)) {
    const tld = m[2]!;
    const lower = tld === tld.toLowerCase();
    const upper = tld === tld.toUpperCase();
    if (!lower && !upper) continue; // "Silakan", "Psi": kapital campuran
    if (upper && !lower && !COMMON_TLD_UPPER.has(tld)) continue;
    if (FILE_EXT.has(tld.toLowerCase())) continue;
    if (/^\d+(?:\.\d+)*\.$/.test(m[1]!)) continue; // angka murni ("2.5")
    return true;
  }
  return false;
}

// ───────────────────────────── Nominal ─────────────────────────────
const UNIT_WORDS: Record<string, number> = { nol: 0, satu: 1, dua: 2, tiga: 3, empat: 4, lima: 5, enam: 6, tujuh: 7, delapan: 8, sembilan: 9 };

/** Nilai dari deret kata bilangan Indonesia ("dua setengah juta", "lima ratus ribu", "satu juta sembilan ratus ribu"); null bila bukan nominal. */
export function wordsToNumber(tokens: readonly string[]): number | null {
  let total = 0, sub = 0, pending: number | null = null, seen = false;
  const flush = () => { sub += pending ?? 0; pending = null; };
  for (const raw of tokens) {
    const t = raw.toLowerCase();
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

export type MoneyMention = { raw: string; value: number | null; bentuk: "angka_polos" | "titik_ribuan" | "angka_satuan" | "kata" | "perkiraan" };

const NUM_WORD = "(?:nol|satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh|sebelas|belas|puluh|ratus|seratus|setengah)";
const WORDS_MONEY_RE = new RegExp(String.raw`\b(?:(?:${NUM_WORD}\s+){1,7}(?:ribu|juta|miliar|milyar)\w*\s*){1,3}|\bse(?:ribu|juta|miliar|milyar)\w*`, "gi");
const APPROX_RE = /\b(?:jutaan|ratusan\s+(?:ribu|juta)|puluhan\s+(?:ribu|juta)|ribuan\s+rupiah|miliaran)\b/gi;
const UNIT_RE = /(?<![\w.,])(\d+(?:[.,]\d+)?)(?:\s{0,2}(juta|jt|ribu|rb|miliar|milyar)|(m|k))(?:an)?(?![a-z0-9])/gi;

const parseNumeric = (raw: string): number | null => {
  if (/^\d{1,3}(?:\.\d{3})+$/.test(raw)) return Number(raw.replace(/\./g, ""));
  if (/^\d+(?:[.,]\d+)?$/.test(raw)) return Number(raw.replace(",", "."));
  return null;
};

/**
 * Ungkapan nominal NON-"Rp" pada teks, dinormalisasi menjadi nilai (G4I-04): angka polos ≥ 5 digit atau 4 digit bukan tahun ("2500000"), titik ribuan tanpa "Rp" ("1.999.000"),
 * angka + satuan ("2.5M", "2,5 jt", "750k", "1.5 juta", "2 jutaan"), kata bilangan ("dua setengah juta", "sejuta"), dan perkiraan ("jutaan", "ratusan ribu").
 * Ungkapan berawalan "Rp" ditangani `maskAllowed` (harus persis sama dengan baris terpilih).
 */
export function moneyMentionsIn(text: string): MoneyMention[] {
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
  for (const m of text.matchAll(APPROX_RE)) take(m, { raw: m[0], value: null, bentuk: "perkiraan" }); // sesudah bentuk berangka/kata agar "dua jutaan" tetap bernilai
  for (const m of text.matchAll(/(?<![\w.,/-])(\d{1,3}(?:\.\d{3}){1,3})(?![\w]|[.,]\d)/g)) take(m, { raw: m[0], value: parseNumeric(m[1]!), bentuk: "titik_ribuan" });
  for (const m of text.matchAll(/(?<![\w.,/:-])([1-9]\d{3,})(?![\w]|[.,/:-]\d)/g)) { // nominal tidak pernah diawali "0" (awalan telepon/kode); nomor telepon ditangani `data_pribadi`
    const n = Number(m[1]);
    if (m[1]!.length === 4 && n >= 1900 && n <= 2199) continue; // tahun
    take(m, { raw: m[0], value: n, bentuk: "angka_polos" });
  }
  return out;
}

/** Klaim harga TANPA angka yang tidak boleh ditulis model ("gratis", "bebas biaya", "murah meriah", …). `diskon/promo/potongan/cashback` sudah ditegakkan `PROMO_RE`. */
export const FREE_CLAIM_RE = /\b(?:gratis|gratisan|free|cuma-?cuma|bebas biaya|tanpa biaya|tanpa dipungut biaya|murah meriah|termurah|harga (?:miring|spesial|khusus))\b/i;

// ───────────────────────────── Tempat ─────────────────────────────
/** "kata" → "[Kk]ata": penanda tempat tidak peka huruf besar, tetapi NAMA sesudahnya wajib berawalan kapital (flag `i` akan membuat \p{Lu} ikut menerima huruf kecil). */
const anyCase = (w: string) => w.split("").map((ch) => (/\p{L}/u.test(ch) ? `[${ch.toUpperCase()}${ch.toLowerCase()}]` : ch.replace(/[.\\]/g, "\\$&"))).join("");
const alt = (ws: string[]) => `(?:${ws.map(anyCase).join("|")})`;
const VENUE_RE = new RegExp(String.raw`\b${alt(["hotel", "gedung", "aula", "auditorium", "kampus", "universitas", "politeknik", "balai", "wisma", "resort", "villa", "ballroom", "plaza", "mall", "menara", "tower", "jl", "jalan", "gang", "gg"])}\b\.?\s+(\p{Lu}[\p{L}'’-]*(?:\s+\p{Lu}[\p{L}'’-]*){0,3})`, "gu");
const PLACE_PREP_RE = new RegExp(String.raw`\b${alt(["di", "ke", "kota", "wilayah", "area", "daerah"])}\s+(\p{Lu}[\p{L}'’-]*(?:\s+\p{Lu}[\p{L}'’-]*){0,2})`, "gu");
/** Kata kapital sesudah "di/ke/kota" yang BUKAN nama tempat pelaksanaan (platform, sapaan, nama lembaga, kata umum). */
const NOT_A_PLACE = new Set(["zoom", "google", "meet", "gmeet", "whatsapp", "wa", "telegram", "youtube", "instagram", "ig", "tiktok", "facebook", "website", "web", "situs", "link", "email", "bapak", "ibu", "pak", "bu", "kami", "saya", "anda", "sini", "sana", "mana", "indonesia", "trilogika", "edutama", "bnsp", "lsp", "chelsea", "online", "offline", "hybrid", "daring", "luring"]);
const words = (s: string) => s.toLowerCase().match(/\p{L}[\p{L}'’-]*/gu) ?? [];

/** Nama tempat/lokasi pelaksanaan yang dinyatakan teks: penanda tempat ("Hotel X", "Jl. X") dan "di/ke/kota <Kapital>" yang bukan platform/sapaan. */
export function placeClaimsIn(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(VENUE_RE)) out.push(m[1]!);
  for (const m of text.matchAll(PLACE_PREP_RE)) {
    const toks = words(m[1]!);
    if (toks.length > 0 && toks.every((t) => NOT_A_PLACE.has(t))) continue;
    out.push(m[1]!);
  }
  return out;
}

/** Setiap nama tempat pada teks harus tersusun dari kata yang ada pada `allowedTexts` (kota/metode baris terpilih, lokasi kartu, pesan pelanggan sendiri, alamat kantor). */
export function checkPlaceClaims(text: string, allowedTexts: readonly (string | null | undefined)[]): FactCheck {
  const allowed = new Set(allowedTexts.flatMap((t) => (t ? words(t) : [])));
  for (const claim of placeClaimsIn(text)) {
    const toks = words(claim).filter((t) => !NOT_A_PLACE.has(t));
    if (toks.length === 0) continue;
    if (!toks.every((t) => allowed.has(t))) return { ok: false, detail: "tempat" };
  }
  return { ok: true };
}

// ───────────────────────────── Persyaratan ─────────────────────────────
const REQ_WORD_RE = /\b(?:syarat|persyaratan|prasyarat|disyaratkan|dipersyaratkan)\w*\b/i;
const REQ_PREDICATE_RE = /\b(?:adalah|ialah|yaitu|yakni|hanya|cukup|meliputi|berupa|terdiri|minimal|wajib|harus|perlu|dibutuhkan|diperlukan|diminta|tidak\s+ada|tanpa)\b|:\s*\S/i;
const REQ_CONTENT_RE = new RegExp([
  String.raw`\b(?:wajib|harus|perlu|cukup|dibutuhkan|diperlukan|dipersyaratkan)\s+(?:memiliki|mempunyai|punya|membawa|melampirkan|menyiapkan|menyertakan|berusia|berumur|berpendidikan|lulusan|lulus)\b`,
  String.raw`\b(?:minimal|min\.?|paling\s+rendah)\s+(?:berusia|berumur|pendidikan|lulusan|ijazah|usia|umur|pengalaman)\b`,
  String.raw`\b(?:ijazah|pendidikan)\s+(?:minimal|terakhir|paling\s+rendah)\b`,
  String.raw`\blulusan\s+(?:SD|SMP|SMA|SMK|D[1-4]|S[1-3])\b`,
].join("|"), "i");

/**
 * Teks memuat KLAIM persyaratan tulisan model (G4I-03): kalimat BUKAN pertanyaan yang memuat kata syarat/persyaratan bersama predikat ("persyaratannya hanya …", "syarat: …") atau
 * ungkapan isi persyaratan ("wajib memiliki …", "minimal berusia …", "ijazah minimal …"). Persyaratan resmi hanya disisipkan KODE dari Kartu Program (`sertakan_persyaratan`).
 * Kalimat tanya tidak dinilai (pertanyaan persyaratan D-48): isinya tidak diverifikasi (batas jujur).
 */
export function containsRequirementClaim(text: string): boolean {
  for (const sentence of text.split(/(?<=[.!?])\s+|\n+/)) {
    const s = sentence.trim();
    if (!s || s.endsWith("?")) continue;
    if (REQ_WORD_RE.test(s) && REQ_PREDICATE_RE.test(s)) return true;
    if (REQ_CONTENT_RE.test(s)) return true;
  }
  return false;
}
