/**
 * Penjaga keluaran (Tahap 4 butir 11; ADR-0023; C01/C02/C16/C17, J8-06). Fungsi murni: dijalankan di server SEBELUM pesan dicatat dan dikirim.
 *
 * Prinsip "persis sama": setiap nominal `Rp…` dan setiap URL pada teks harus identik dengan nilai di baris jadwal TERBUKA milik KODE program
 * yang sedang dibahas (bukan sembarang baris Buka: HACCP ≠ PHACCP, CHEF per kota × skema, TOT per jenjang). Program tanpa baris, atau kartu
 * ber-aturan TANPA HARGA, ⇒ tidak ada nilai yang diizinkan ⇒ harga/tautan APA PUN diblokir. Angka tanpa "Rp" ("2,5 juta", "1.999.000"),
 * promo/diskon/kuota terbatas, teks internal, janji waktu, nomor telepon/email/alamat, dan batas gaya ditegakkan oleh `validateAnswerText`
 * terhadap teks yang nilai sahnya sudah diganti penanda netral.
 *
 * BATAS JUJUR (J8-07): kode menjamin nilai berasal dari baris Buka KODE yang DINYATAKAN model; kode tidak dapat membuktikan bahwa model
 * membahas program yang sama dengan pelanggan, atau bahwa syarat GERBANG SYARAT sudah dipenuhi — itu diukur di set uji (butir 14).
 */
import type { AgentConfigV1 } from "@/modules/ai-agents";
import { formatCutoffWib } from "@/modules/program-cards";
import { checkDateClaims, checkPlaceClaims, containsRegistrationOpenClaim, containsRequirementClaim, dateFactsFrom, openClaimBatchMentions, splitSentences, withoutBatchCodeBeforeDate } from "@/modules/shared/fact-text";
import { checkSapaanNama, validateAnswerText, validateContentOnly, type ValidationResult } from "./ai-output";
import type { CustomerFacts } from "./customer-facts";
import { checkAlamatDiumumkan, checkPertanyaanBertumpuk, checkTanyaUlang } from "./question-rules";

/** Baris jadwal terbuka untuk penjaga. Kolom jadwal/lokasi (opsional) memakai NAMA KOLOM `program_batches` agar baris basis data dapat dipakai apa adanya; dari sinilah tanggal dan tempat yang sah diturunkan (G4I-03). */
export type GuardRow = { priceText: string | null; dpText: string | null; registrationUrl: string | null; trainingDates?: string | null; cutoffAt?: Date | null; examDate?: string | null; examLocation?: string | null; kota?: string | null; method?: string | null; /** nama program dan skema baris (ditampilkan ke model: mis. "Demi Chef (Wilayah Jawa)") ikut sebagai sumber sah tempat */ program?: string | null; skema?: string | null };
/**
 * Fakta tambahan untuk penjaga tanggal dan tempat. Sumber SAH tanggal/tempat pelaksanaan: baris terpilih (di `GuardScope`), lokasi + NAMA Kartu Program yang dibahas, alamat kantor resmi
 * (hanya untuk kalimat tentang kantor/alamat), dan teks kartu (`kartuTeks`: hanya TAHUN acuan resmi di dalamnya, mis. "SKKNI Nomor 333 Tahun 2020", sah untuk klaim tahun telanjang).
 * D-55 (ADR-0044; menggantikan pilihan ADR-0039 §6): apa yang DIKETIK pelanggan BUKAN lagi sumber sah tanggal maupun tempat pelaksanaan. Kota dari memori pelanggan (`knownKota`, D-48) dan ketikan pelanggan
 * (`customerOriginTexts`) HANYA sah sebagai KOTA ASAL pelanggan dalam konteks asal yang dapat dipastikan kode (`checkPlaceClaims` → `isOriginContext`).
 */
export type GuardFacts = {
  kartuLokasi?: string | null; kartuNama?: string | null; kartuTeks?: string | null; alamatKantor?: string | null;
  /** kota pelanggan dari memori/tervalidasi (D-48): hanya sebagai kota ASAL, bukan lokasi pelaksanaan (D-55) */
  knownKota?: string | null;
  /** ketikan pelanggan: hanya sumber kota ASAL dalam konteks asal; TIDAK PERNAH sumber tanggal atau tempat pelaksanaan (D-55) */
  customerOriginTexts?: readonly string[];
  /** nama pelanggan dari memori: "Bu Mei" tidak dibaca klaim bulan; hanya sebutan bersapaan yang dikecualikan, bukan sumber tanggal */
  nama?: string | null;
};
export type GuardScope = { rows: GuardRow[]; /** false ⇒ kartu TANPA HARGA atau program tak diizinkan: tidak ada nilai sah. */ valuesAllowed: boolean; /** Baris terpilih yang menjadi sumber TANGGAL walau harga/tautannya ambigu antarbaris (nilai harga tetap diblokir). Tanpa ini: `rows` bila `valuesAllowed`. */ dateRows?: GuardRow[] };

const MONEY_RE = /\bRp\.?\s{0,2}\d[\d.,]{0,18}\d|\bRp\.?\s{0,2}\d/gi;
const URL_FIND_RE = /https?:\/\/[^\s<>"')\]]{1,2000}/gi;

const digitsOf = (s: string) => s.replace(/\D/g, "");
const trimUrlTail = (u: string) => u.replace(/[.,;:!?]+$/, "");

/** Himpunan nominal sah (hanya digit) dari kolom Investasi dan DP baris terbuka. */
export function allowedAmounts(rows: GuardRow[]): Set<string> {
  const out = new Set<string>();
  for (const r of rows) for (const cell of [r.priceText, r.dpText]) for (const m of (cell ?? "").matchAll(MONEY_RE)) { const d = digitsOf(m[0]); if (d) out.add(d); }
  return out;
}

export type MaskResult = { ok: true; text: string; amounts: number; urls: number } | { ok: false; rule: string };

/** Mengganti nilai sah dengan penanda netral (HARGA/LINK). Nilai tidak sah ⇒ `nominal_tidak_sesuai` / `url_tidak_sesuai`. */
export function maskAllowed(text: string, scope: GuardScope): MaskResult {
  const amounts = scope.valuesAllowed ? allowedAmounts(scope.rows) : new Set<string>();
  const links = new Set(scope.valuesAllowed ? scope.rows.map((r) => r.registrationUrl).filter((u): u is string => !!u) : []);
  let amountsSeen = 0, urlsSeen = 0, bad: string | null = null;
  let t = text.replace(URL_FIND_RE, (m) => {
    const u = trimUrlTail(m);
    if (!links.has(u)) { bad = "url_tidak_sesuai"; return m; }
    urlsSeen++;
    return "LINK" + m.slice(u.length);
  });
  if (bad) return { ok: false, rule: bad };
  t = t.replace(MONEY_RE, (m) => {
    if (!amounts.has(digitsOf(m))) { bad = "nominal_tidak_sesuai"; return m; }
    amountsSeen++;
    return "HARGA";
  });
  if (bad) return { ok: false, rule: bad };
  return { ok: true, text: t, amounts: amountsSeen, urls: urlsSeen };
}

/**
 * Fakta pada teks MODEL yang tidak boleh dikarang (G4I-03; D-55): tanggal (harus cocok dengan tanggal diklat/tutup pendaftaran/ujian baris terpilih; ketikan pelanggan BUKAN sumber), klaim
 * persyaratan (hanya KODE yang menyisipkan persyaratan dari Kartu Program), nama tempat (hanya kota/metode baris terpilih, lokasi/nama kartu, alamat kantor resmi; kota asal pelanggan hanya dalam konteks asal),
 * (pernyataan pendaftaran masih dibuka dinilai terpisah oleh `checkRegistrationStatus`, G4R-02). Pelanggaran = tahan → eskalasi (bukan perbaikan gaya), sama seperti harga/tautan. Heuristik; batasnya di ADR-0039 §6 dan ADR-0044 §6.
 */
const escapeRe = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export function checkFacts(rawText: string, scope: GuardScope, f: GuardFacts = {}): ValidationResult {
  // Sebutan nama pelanggan dari memori bersapaan ("Bu Mei") dibuang sebelum diuji: nama yang kebetulan nama bulan/kota bukan klaim tanggal/tempat dan tidak menjadi sumber sah apa pun.
  const namaToks = (f.nama ?? "").trim().split(/\s+/).filter(Boolean).map(escapeRe);
  const alt = namaToks.join("|");
  const text = namaToks.length ? rawText.replace(new RegExp(String.raw`\b(?:pak|bapak|bpk|bu|ibu|mas|mbak|mba|kak)\s+(?:${alt})(?:\s+(?:${alt}))*\b`, "gi"), " ") : rawText; // "Bu Mei" untuk nama "Mei Lestari" juga dibuang (sapaan dengan nama depan sah)
  const rows = scope.dateRows ?? (scope.valuesAllowed ? scope.rows : []);
  const refTexts = f.kartuTeks ? [f.kartuTeks] : [];
  const sourcesOf = (r: GuardRow) => [r.trainingDates, r.cutoffAt ? formatCutoffWib(r.cutoffAt) : null, r.examDate];
  // Satu baris: seluruh teks dicocokkan dengan tanggal baris itu. BEBERAPA baris (batch berbeda): tiap KALIMAT harus cocok dengan SATU baris utuh (tanggal diklat batch A tidak boleh
  // dipasangkan dengan tutup pendaftaran batch B); menyebut dua batch = dua kalimat.
  // P110-2: "Batch 20, 17 Januari 2027" — kode batch di depan tanggal tidak dibaca sebagai hari ("20, 17 Januari" = hari 20 dan 17); HANYA untuk penilaian tanggal, tanggal "17 Januari 2027" tetap divalidasi terhadap jadwal.
  // Hanya label batch|gelombang|angkatan|kloter ("Periode 15, 17 Januari" dan "Kelas 16, 17 Januari" tetap dibaca dua hari); angka N yang sebenarnya hari pada keempat label itu tidak divalidasi (batas jujur, ADR-0044 §10.4).
  const dateText = withoutBatchCodeBeforeDate(text);
  const dateOk = rows.length <= 1
    ? checkDateClaims(dateText, dateFactsFrom(rows.flatMap(sourcesOf), refTexts)).ok
    : splitSentences(dateText).every((sentence) => rows.some((r) => checkDateClaims(sentence, dateFactsFrom(sourcesOf(r), refTexts)).ok));
  if (!dateOk) return { ok: false, rule: "tanggal_tidak_sesuai" };
  if (containsRequirementClaim(text)) return { ok: false, rule: "persyaratan_dari_model" };
  const places = [...rows.flatMap((r) => [r.kota, r.method, r.examLocation, r.program, r.skema]), f.kartuLokasi, f.kartuNama];
  if (!checkPlaceClaims(text, places, [f.alamatKantor], refTexts, [f.knownKota, ...(f.customerOriginTexts ?? [])]).ok) return { ok: false, rule: "lokasi_tidak_sesuai" };
  return { ok: true };
}

/**
 * G4R-02 (D-55; ADR-0044 §4): "masih dibuka / masih bisa daftar / kuota masih tersedia / silakan mendaftar …" pada teks MODEL hanya lolos bila status buka DIHITUNG KODE terbuka (`terbuka === true`);
 * selain itu (false/undefined: gagal-tertutup) ⇒ `status_pendaftaran_tidak_sesuai` (tahan → eskalasi, bukan perbaikan gaya). Dipanggil `decideReply` SESUDAH pemeriksaan tautan/brief/persyaratan agar alasan
 * tahanan yang lebih spesifik (mis. `tautan:jadwal_tidak_layak`) tetap didahulukan; teks pemilik (brief, persyaratan) tidak dinilai.
 * P104-1 (ADR-0044 §10): `batchTutup` = kode batch program itu yang TIDAK boleh ditawarkan. Walau status program terbuka (batch lain buka) dan model tidak mengisi `kode_batch`, kalimat yang menyatakan
 * pendaftaran masih dibuka sambil menyebut salah satu kode itu ("Pendaftaran batch B-1 masih dibuka." padahal B-1 tutup) ⇒ ditahan (aturan yang sama; kode batch yang disebut ada pada `detail`).
 */
export function checkRegistrationStatus(text: string, terbuka: boolean | undefined, batchTutup: readonly string[] = []): ValidationResult & { detail?: string } {
  if (!containsRegistrationOpenClaim(text)) return { ok: true };
  if (terbuka !== true) return { ok: false, rule: "status_pendaftaran_tidak_sesuai" };
  const disebut = openClaimBatchMentions(text, batchTutup)[0];
  return disebut === undefined ? { ok: true } : { ok: false, rule: "status_pendaftaran_tidak_sesuai", detail: disebut };
}

/** Teks dari model: nilai sah dimasker, lalu seluruh aturan isi + gaya. */
export function guardAnswer(text: string, cfg: Pick<AgentConfigV1, "batasGaya" | "emoji">, scope: GuardScope, opts: { nama?: string | null; /** Data pelanggan yang SUDAH diketahui (memori + hasil validasi jawaban ini): menanyakannya lagi = `tanya_ulang`. */ known?: CustomerFacts; /** Gerbang nama+kota SELESAI (D-48): nama/kota tidak boleh diminta lagi walau tidak diketahui. */ tutup?: readonly ("nama" | "kota")[]; /** `sertakan_alamat=true`: teks model tidak boleh mengumumkan bahwa alamat akan disertakan. */ sertakanAlamat?: boolean; /** Fakta tambahan untuk penjaga tanggal dan tempat (G4I-03; D-55). */ fakta?: GuardFacts } = {}): ValidationResult {
  const m = maskAllowed(text, scope);
  if (!m.ok) return m;
  const r = validateAnswerText(m.text, cfg);
  if (!r.ok) return r;
  const fakta = checkFacts(m.text, scope, opts.fakta); // G4I-03: tanggal, klaim persyaratan, dan nama tempat harus berasal dari sumber resmi (ditahan → eskalasi, bukan perbaikan gaya)
  if (!fakta.ok) return fakta;
  const sapaan = checkSapaanNama(m.text, opts.nama); // D-38: nama pelanggan selalu didahului Pak/Bu
  if (!sapaan.ok) return sapaan;
  // U19P-01 (ADR-0036): mutu pertanyaan. Diperiksa pada teks yang sudah dimasker (nilai sah → penanda netral); semuanya dapat diperbaiki SEKALI (FIXABLE_RULES).
  const ulang = checkTanyaUlang(m.text, opts.known ?? {}, opts.tutup ?? []);
  if (!ulang.ok) return ulang;
  const tumpuk = checkPertanyaanBertumpuk(m.text);
  if (!tumpuk.ok) return tumpuk;
  if (opts.sertakanAlamat) { const al = checkAlamatDiumumkan(m.text); if (!al.ok) return al; }
  return { ok: true };
}

/** Teks yang disusun KODE dari template kartu pemilik (brief): dikecualikan dari batas gaya dan dari kata biasa "internal"; penanda internal khusus, nilai "persis sama", janji waktu, promo, dan data pribadi tetap diblokir. */
export function guardComposed(text: string, scope: GuardScope): ValidationResult {
  const m = maskAllowed(text, scope);
  if (!m.ok) return m;
  return validateContentOnly(m.text, { trustedTemplate: true });
}

/** Pemeriksaan akhir atas SELURUH teks yang akan dikirim (setelah brief/tautan disusun): hanya nilai sah yang boleh ada. */
export function guardFinal(text: string, scope: GuardScope): ValidationResult {
  const m = maskAllowed(text, scope);
  return m.ok ? { ok: true } : m;
}

/**
 * Mempersempit baris terbuka ke cakupan yang TIDAK ambigu. Bila baris yang tersisa memiliki lebih dari satu kombinasi harga/DP atau lebih dari satu tautan
 * (mis. CHEF: dua skema pada batch yang sama), tidak ada nilai yang diizinkan: model harus menyebut batch/skema yang spesifik (kalau tidak ⇒ eskalasi).
 */
export function buildScope(rows: Array<GuardRow & { skema?: string | null }>, valuesAllowed: boolean): GuardScope & { ambiguous: boolean } {
  if (!valuesAllowed || rows.length === 0) return { rows: [], valuesAllowed: false, ambiguous: false };
  const prices = new Set(rows.map((r) => `${digitsOf(r.priceText ?? "")}|${digitsOf(r.dpText ?? "")}`));
  const urls = new Set(rows.map((r) => r.registrationUrl ?? ""));
  if (prices.size > 1 || urls.size > 1) return { rows: [], valuesAllowed: false, ambiguous: true, dateRows: rows }; // harga/tautan diblokir, tetapi jadwal batch yang cocok tetap sumber TANGGAL
  return { rows, valuesAllowed: true, ambiguous: false };
}
