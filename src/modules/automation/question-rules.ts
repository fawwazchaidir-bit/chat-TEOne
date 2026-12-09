/**
 * Aturan mutu pertanyaan jawaban AI (U19P-01; ADR-0036). Fungsi murni, tanpa jaringan/DB; dipakai `guardAnswer` (output-guard.ts) sebelum pesan dikirim.
 *
 *  - `tanya_ulang`            : teks menanyakan lagi data yang SUDAH diketahui (memori data pelanggan).
 *  - `pertanyaan_bertumpuk`   : SATU pertanyaan meminta lebih dari satu KELOMPOK data. Nama + kota asal = SATU kelompok ("identitas"; bentuk yang berlaku di D-38).
 *  - `alamat_diumumkan`       : bila `sertakan_alamat=true`, teks model menyebut bahwa alamat "akan disertakan/dikirim" (U23); alamatnya ditambahkan KODE, bukan diumumkan model.
 *
 * Cara kerja: teks dipecah menjadi kalimat; sebuah kalimat adalah "PERMINTAAN DATA" bila berakhir/memuat "?" atau memuat kata-kerja meminta (ASK_RE: "boleh tahu", "mohon
 * sebutkan", …). Hanya kalimat permintaan yang diperiksa — kalimat PERNYATAAN ("Nama program ini KPK 17", "kantor kami di kota Bandung") tidak pernah terkena. Kelompok data dikenali dari
 * DAFTAR KATA di bawah (heuristik, BUKAN pemahaman bahasa): pelanggaran yang lolos diukur di set uji; positif palsu dikendalikan oleh tes negatif.
 * Semua pola berbatas panjang (waktu linear); kalimat dipotong 1500 karakter sebelum diperiksa.
 */
import type { CustomerFacts } from "./customer-facts";

export type GroupKey = "nama" | "kota" | "kualifikasi" | "jabatan" | "tempat_kerja" | "jumlah_peserta" | "waktu" | "program";

/** Kata-kerja meminta/menanyakan (kalimat tanpa tanda tanya tetap dihitung permintaan). "mohon/minta/tolong/silakan" sendirian sudah cukup (gaya WhatsApp: "Mohon nama dan jabatan Bapak ya"). */
const STRONG_RE = /\b(?:boleh|bisa|mohon|silakan|silahkan|tolong|minta)\b[^.!?\n]{0,30}\b(?:tahu|tau|info(?:rmasikan)?|sebut(?:kan)?|beri(?:tahu|kan)?|kabari(?:kan)?|share|konfirmasi(?:kan)?|isi|lengkapi|tulis(?:kan)?|ceritakan)\b|\b(?:mohon|minta|tolong|silakan|silahkan)\b|\b(?:kami|saya)\s+(?:ingin|perlu|mau)\s+(?:tahu|menanyakan|bertanya)\b/i;
/** Kata tanya. Dihitung sebagai permintaan bila kalimat memuat "?" (WH_RE) atau kata tanya itu berada di AKHIR kalimat (WH_END_RE; "Nama Bapak siapa ya."). */
const WH_RE = /\b(?:apakah|siapa|kapan|berapa|bagaimana|dimana|di\s+mana|mana|apa)\b/i;
const WH_END_RE = /\b(?:siapa|apa|mana|kapan|dimana)\s*(?:ya|yah|nih|dong|kak|pak|bu|bapak|ibu)?\s*[.!]*$/i;
/** Kata tanya sebagai kata ganti tak tentu ("kota mana saja", "kapan saja", "apa pun", "kapan pun") BUKAN permintaan; dibuang sebelum pemeriksaan. */
const INDEF_RE = /\b(?:apa|siapa|kapan|mana|bagaimana|berapa|dimana|di\s+mana)\s+(?:saja|aja|pun)\b|\b(?:apa|siapa|kapan|mana|bagaimana)pun\b/gi;
const SELF = String.raw`(?:bapak\/ibu|bapak|ibu|kakak|kak|anda)`;

/** Kelompok data → pola. Daftar kata sengaja eksplisit agar mudah diaudit dan diubah (ADR-0036 §4). Akhiran "-nya" dikenali ("jabatannya", "kotanya"). */
const GROUP_RES: Record<GroupKey, RegExp> = {
  // NAMA pelanggan. "nama" saja tidak cukup: nama program/kelas/sertifikat/dll. bukan data pelanggan.
  nama: /\bnama(?:nya)?\b(?!\s+(?:program|kelas|pelatihan|diklat|sertifikasi|sertifikat|peserta|batch|skema|jadwal|kegiatan|acara|materi|kode|kantor|lembaga|usaha|perusahaan|instansi|koperasi|organisasi|hotel|restoran|resto|toko|pic|rekening|bank))|\bsiapa\s+(?:ya\s+)?(?:nama|namanya)\b|\b(?:bapak\/ibu|bapak|ibu|kakak|kak|anda)\s+siapa\b|\bdengan\s+siapa\b|\bsiapa\s+(?:yang\s+)?(?:saya\s+)?(?:sapa|panggil)\b|\bbisa\s+(?:kami\s+)?dipanggil\b|\bpanggilan\b/i,
  // KOTA ASAL / domisili pelanggan. "kota mana" saja TIDAK cukup ("kelas di kota mana" = lokasi program); harus tertuju pada pelanggan.
  kota: new RegExp([
    String.raw`\b(?:dari|asal)\s+kota\s+mana\b`, String.raw`\bkota\s+(?:asal|domisili|tinggal)\b`, String.raw`\bkotanya\b`, String.raw`\bkota\s+${SELF}\b`,
    String.raw`\b${SELF}\s+(?:berasal\s+)?(?:dari|asal)\s+mana\b`, String.raw`\bkota\s+${SELF}\s+(?:mana|apa)\b`,
    String.raw`\bberdomisili\b`, String.raw`\bdomisili(?:nya)?\b`, String.raw`\bberasal\s+dari\b`, String.raw`\btinggal(?:nya)?\s+di\s*(?:mana|kota)\b`,
    String.raw`\basal(?:nya)?\s+(?:dari\s+)?(?:mana|kota)\b`, String.raw`\bdaerah\s+(?:mana|asal)\b`, String.raw`(?:^|[,:]\s*)kota\s*(?=[,?]|$|\s+dan\b)`,
  ].join("|"), "i"),
  // KUALIFIKASI / persyaratan: pendidikan, pengalaman, sertifikat yang dimiliki.
  kualifikasi: /\bkualifikasi(?:nya)?\b|\bpendidikan(?:nya)?(?:\s+terakhir)?\b|\blatar\s+belakang\b|\bpengalaman(?:nya)?\b|\bijazah\b|\blulusan\b|\bjurusan\b|\bsertifikat\s+(?:kompetensi\s+)?(?:yang\s+)?(?:dimiliki|sudah|telah|pernah)\b|\b(?:sudah|telah|pernah)\s+(?:memiliki|punya|mengikuti|ikut)\s+(?:sertifikat|sertifikasi|pelatihan|diklat)\b|\bberapa\s+tahun\s+(?:pengalaman|bekerja|menjabat)\b/i,
  // JABATAN / peran pekerjaan.
  jabatan: /\bjabatan(?:nya)?\b|\bposisi(?:nya)?\b|\bmenjabat\b|\bmengelola\b|\bsebagai\s+apa\b|\bprofesi(?:nya)?\b|\bpekerjaan(?:nya)?\b|\bbidang\s+(?:kerja|usaha|apa)\b|\bbekerja\s+sebagai\b|\bsedang\s+bersiap\b|\bperan(?:nya)?\s+(?:apa|di)\b/i,
  // TEMPAT KERJA / organisasi.
  tempat_kerja: /\btempat\s+kerja(?:nya)?\b|\b(?:bekerja|kerja(?:nya)?)\s+di\b|\binstansi\b|\bperusahaan\b|\blembaga\b|\borganisasi\b|\bnama\s+(?:usaha|perusahaan|instansi|lembaga|koperasi|organisasi|hotel|restoran|resto)\b|\b(?:usaha|perusahaan|lembaga|organisasi)\s+(?:apa|mana)\b/i,
  jumlah_peserta: /\bberapa\s+(?:banyak\s+)?(?:orang|org|peserta(?:nya)?)\b|\bjumlah\s+(?:peserta(?:nya)?|orang|org)\b|\bpeserta(?:nya)?\s+berapa\b/i,
  // TARGET WAKTU ikut.
  waktu: /\bkapan\b|\bbulan\s+apa\b|\brencana(?:nya)?\s+(?:ikut(?:nya)?|mengikuti|daftar|mendaftar)\b|\btarget\s+(?:waktu|ikut)\b/i,
  // PROGRAM yang diminati.
  program: /\bprogram\s+(?:apa|mana)\b|\b(?:diminati|diincar|dicari)\b|\bpelatihan\s+(?:apa|mana)\b/i,
};

/** Pemetaan ke KELOMPOK yang dihitung: nama + kota = SATU kelompok "identitas" (D-38); lainnya masing-masing satu. */
const BUCKET: Record<GroupKey, string> = { nama: "identitas", kota: "identitas", kualifikasi: "kualifikasi", jabatan: "jabatan", tempat_kerja: "tempat_kerja", jumlah_peserta: "jumlah_peserta", waktu: "waktu", program: "program" };

const MAX_SENTENCE = 1500;
const BULLET_RE = /^(?:[-*•–]|\d{1,2}[.)])\s+/;
/** Memecah teks menjadi kalimat (akhir kalimat . ! ? atau baris baru). Butir daftar ("- Nama") digabung ke baris pembuka agar "Mohon info:\n- Nama\n- Jabatan" terhitung SATU permintaan. */
export function splitSentences(text: string): string[] {
  const merged: string[] = [];
  for (const line of text.split(/\n+/).map((l) => l.trim()).filter(Boolean)) {
    if (BULLET_RE.test(line) && merged.length > 0) merged[merged.length - 1] += `, ${line.replace(BULLET_RE, "")}`;
    else merged.push(line);
  }
  return merged.flatMap((l) => l.split(/(?<=[.!?])\s+/)).map((s) => s.trim().slice(0, MAX_SENTENCE)).filter(Boolean);
}
/**
 * Bagian kalimat yang MEMINTA data: dari klausa pemicu pertama (kata kerja meminta / kata tanya) sampai akhir. Klausa pernyataan sebelum pemicu ("… tidak ada syarat pendidikan, kapan Bapak ikut?")
 * tidak dihitung. Tanpa pemicu tetapi ada "?" ⇒ seluruh kalimat. Bukan permintaan ⇒ null.
 */
function askScope(sentence: string): string | null {
  const clean = sentence.replace(INDEF_RE, " ");
  const hasQ = clean.includes("?");
  const clauses = clean.split(/[,;:]+\s*/).filter((c) => c.trim());
  const idx = clauses.findIndex((c) => STRONG_RE.test(c) || (hasQ && WH_RE.test(c)) || WH_END_RE.test(c));
  if (idx >= 0) return clauses.slice(idx).join(", ");
  return hasQ ? clean : null;
}
/** Kalimat permintaan data = ada bagian yang meminta (kata-kerja meminta, kata tanya, atau "?"). Pernyataan murni bukan permintaan. */
export const isAskSentence = (s: string): boolean => askScope(s) !== null;
/** Kelompok data (kunci rinci) yang diminta oleh SATU kalimat; kosong bila bukan permintaan. */
export function groupsAsked(sentence: string): GroupKey[] {
  const scope = askScope(sentence);
  if (scope === null) return [];
  return (Object.keys(GROUP_RES) as GroupKey[]).filter((k) => GROUP_RES[k].test(scope));
}

export type QuestionViolation = { ok: true } | { ok: false; rule: "tanya_ulang" | "pertanyaan_bertumpuk"; detail: string };

/** `pertanyaan_bertumpuk`: ada kalimat permintaan yang meminta > 1 kelompok (nama+kota dihitung satu). `detail` = kelompok (tanpa isi pelanggan). */
export function checkPertanyaanBertumpuk(text: string): QuestionViolation {
  for (const s of splitSentences(text)) {
    const buckets = new Set(groupsAsked(s).map((g) => BUCKET[g]));
    if (buckets.size > 1) return { ok: false, rule: "pertanyaan_bertumpuk", detail: [...buckets].sort().join("+") };
  }
  return { ok: true };
}

/** `tanya_ulang`: kalimat permintaan menanyakan data yang SUDAH diketahui (nama/kota/kualifikasi pada memori). */
export function checkTanyaUlang(text: string, known: CustomerFacts, tutup: readonly ("nama" | "kota")[] = []): QuestionViolation {
  // `tutup` = gerbang nama+kota SELESAI (D-48): 2× diminta tanpa jawaban ⇒ nama/kota tidak boleh diminta lagi walau datanya tidak ada.
  for (const s of splitSentences(text)) {
    const asked = groupsAsked(s);
    for (const k of ["nama", "kota", "kualifikasi"] as const) if ((known[k] || (k !== "kualifikasi" && tutup.includes(k))) && asked.includes(k)) return { ok: false, rule: "tanya_ulang", detail: k };
  }
  return { ok: true };
}

/**
 * `alamat_diumumkan` (U23): teks model yang JANJI akan menyertakan alamat ("informasi alamat kantor akan kami sertakan", "alamat akan dikirim"). Hanya dievaluasi bila `sertakan_alamat=true`.
 * Kalimat pengantar biasa dalam bentuk sekarang ("Berikut alamat kantor kami.") dan kalimat yang menyebut "alamat" tanpa janji TIDAK terkena.
 */
const ALAMAT_DIUMUMKAN_RE = new RegExp([
  String.raw`\balamat\b(?!\s+(?:e-?mail|email|surel|pengiriman|rumah|whatsapp|wa\b))[^.!?\n]{0,60}\b(?:akan|segera|nanti)\b[^.!?\n]{0,30}\b(?:sertakan|disertakan|kirim|dikirim|kirimkan|dikirimkan|lampirkan|dilampirkan|cantumkan|dicantumkan|berikan|diberikan|sampaikan|disampaikan|tambahkan|ditambahkan)\b`,
  String.raw`\b(?:akan|segera|nanti)\b[^.!?\n]{0,30}\b(?:sertakan|disertakan|kirim|dikirim|kirimkan|dikirimkan|lampirkan|dilampirkan|cantumkan|dicantumkan|berikan|diberikan|sampaikan|disampaikan|tambahkan|ditambahkan)\b[^.!?,;\n]{0,40}\balamat\b(?!\s+(?:e-?mail|email|surel|pengiriman|rumah|whatsapp|wa\b))`,
].join("|"), "i");
export function checkAlamatDiumumkan(text: string): { ok: true } | { ok: false; rule: "alamat_diumumkan" } {
  for (const s of splitSentences(text)) if (ALAMAT_DIUMUMKAN_RE.test(s)) return { ok: false, rule: "alamat_diumumkan" };
  return { ok: true };
}

// Untuk dokumentasi/tes: daftar kelompok yang dikenali.
export const KNOWN_GROUPS: readonly GroupKey[] = Object.keys(GROUP_RES) as GroupKey[];
