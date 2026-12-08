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
 * Semua pola berbatas panjang (waktu linear); kalimat dipotong 400 karakter sebelum diperiksa.
 */
import type { CustomerFacts } from "./customer-facts";

export type GroupKey = "nama" | "kota" | "kualifikasi" | "jabatan" | "tempat_kerja" | "jumlah_peserta" | "waktu" | "program";

/** Kata-kerja meminta/menanyakan (kalimat tanpa tanda tanya tetap dihitung permintaan). */
const ASK_RE = /\b(?:boleh|bisa|mohon|silakan|silahkan|tolong|minta)\b[^.!?\n]{0,30}\b(?:tahu|info(?:rmasikan)?|sebut(?:kan)?|beri(?:tahu|kan)?|kabari(?:kan)?|share|konfirmasi(?:kan)?|isi|lengkapi|tulis(?:kan)?|ceritakan)\b|\b(?:kami|saya)\s+(?:ingin|perlu|mau)\s+(?:tahu|menanyakan|bertanya)\b|\b(?:apakah|siapa|kapan|berapa|bagaimana|dimana|di\s+mana|mana|apa)\b/i;

/** Kelompok data → pola. Daftar kata sengaja eksplisit agar mudah diaudit dan diubah (ADR-0036 §4). */
const GROUP_RES: Record<GroupKey, RegExp> = {
  // NAMA pelanggan. "nama" saja tidak cukup: nama program/kelas/dll. bukan data pelanggan.
  nama: /\bnama(?:nya)?\b(?!\s+(?:program|kelas|pelatihan|diklat|sertifikasi|batch|skema|jadwal|kegiatan|acara|materi|kode|kantor|lembaga|usaha|perusahaan|instansi|koperasi|organisasi|hotel|restoran|resto|toko))|\bsiapa\s+(?:ya\s+)?(?:nama|namanya)\b|\b(?:bapak\/ibu|bapak|ibu|kakak|kak|anda)\s+siapa\b|\bdengan\s+siapa\b|\bsiapa\s+(?:yang\s+)?(?:saya\s+)?(?:sapa|panggil)\b|\bbisa\s+(?:kami\s+)?dipanggil\b|\bpanggilan\b/i,
  // KOTA ASAL / domisili pelanggan ("kota" saja tidak cukup: "di kota Bandung" adalah pernyataan lokasi program).
  kota: /\b(?:dari|asal)\s+(?:kota\s+)?mana\b|\bkota\s+(?:mana|apa|asal|domisili|tinggal)\b|\bberdomisili\b|\bdomisili\b|\bberasal\s+dari\b|\btinggal\s+di\s+(?:mana|kota)\b|\basal(?:nya)?\s+(?:dari\s+)?(?:mana|kota)\b|\bdaerah\s+(?:mana|asal)\b/i,
  // KUALIFIKASI / persyaratan: pendidikan, pengalaman, sertifikat yang dimiliki.
  kualifikasi: /\bkualifikasi\b|\bpendidikan(?:\s+terakhir)?\b|\blatar\s+belakang\b|\bpengalaman\b|\bijazah\b|\blulusan\b|\bsertifikat\s+(?:kompetensi\s+)?(?:yang\s+)?(?:dimiliki|sudah|telah|pernah)\b|\b(?:sudah|telah|pernah)\s+(?:memiliki|punya|mengikuti|ikut)\s+(?:sertifikat|sertifikasi|pelatihan|diklat)\b|\bberapa\s+tahun\s+(?:pengalaman|bekerja|menjabat)\b/i,
  // JABATAN / peran pekerjaan.
  jabatan: /\bjabatan\b|\bposisi\b|\bmenjabat\b|\bmengelola\b|\bsebagai\s+apa\b|\bprofesi\b|\bpekerjaan\b|\bbidang\s+(?:kerja|usaha|apa)\b|\bbekerja\s+sebagai\b|\bsedang\s+bersiap\b|\bperan(?:nya)?\s+(?:apa|di)\b/i,
  // TEMPAT KERJA / organisasi.
  tempat_kerja: /\btempat\s+kerja\b|\bbekerja\s+di\b|\binstansi\b|\bnama\s+(?:usaha|perusahaan|instansi|lembaga|koperasi|organisasi|hotel|restoran|resto)\b|\b(?:usaha|perusahaan|lembaga|organisasi)\s+(?:apa|mana)\b|\basal\s+(?:instansi|perusahaan|lembaga)\b/i,
  jumlah_peserta: /\bberapa\s+(?:orang|peserta)\b|\bjumlah\s+(?:peserta|orang)\b/i,
  // TARGET WAKTU ikut.
  waktu: /\bkapan\b|\bbulan\s+apa\b|\brencana\s+(?:ikut|mengikuti|daftar|mendaftar)\b|\btarget\s+(?:waktu|ikut)\b/i,
  // PROGRAM yang diminati.
  program: /\bprogram\s+(?:apa|mana)\b|\b(?:diminati|diincar|dicari)\b|\bpelatihan\s+(?:apa|mana)\b/i,
};

/** Pemetaan ke KELOMPOK yang dihitung: nama + kota = SATU kelompok "identitas" (D-38); lainnya masing-masing satu. */
const BUCKET: Record<GroupKey, string> = { nama: "identitas", kota: "identitas", kualifikasi: "kualifikasi", jabatan: "jabatan", tempat_kerja: "tempat_kerja", jumlah_peserta: "jumlah_peserta", waktu: "waktu", program: "program" };

const MAX_SENTENCE = 400;
/** Memecah teks menjadi kalimat (akhir kalimat . ! ? atau baris baru). Tanda tanya dipertahankan pada kalimat. */
export function splitSentences(text: string): string[] {
  return text.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim().slice(0, MAX_SENTENCE)).filter(Boolean);
}
/** Kalimat permintaan data = mengandung "?" atau kata-kerja meminta. Pernyataan murni bukan permintaan. */
export const isAskSentence = (s: string): boolean => s.includes("?") || ASK_RE.test(s);
/** Kelompok data (kunci rinci) yang diminta oleh SATU kalimat; kosong bila bukan permintaan. */
export function groupsAsked(sentence: string): GroupKey[] {
  if (!isAskSentence(sentence)) return [];
  return (Object.keys(GROUP_RES) as GroupKey[]).filter((k) => GROUP_RES[k].test(sentence));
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
export function checkTanyaUlang(text: string, known: CustomerFacts): QuestionViolation {
  for (const s of splitSentences(text)) {
    const asked = groupsAsked(s);
    for (const k of ["nama", "kota", "kualifikasi"] as const) if (known[k] && asked.includes(k)) return { ok: false, rule: "tanya_ulang", detail: k };
  }
  return { ok: true };
}

/**
 * `alamat_diumumkan` (U23): teks model yang JANJI akan menyertakan alamat ("informasi alamat kantor akan kami sertakan", "alamat akan dikirim"). Hanya dievaluasi bila `sertakan_alamat=true`.
 * Kalimat pengantar biasa dalam bentuk sekarang ("Berikut alamat kantor kami.") dan kalimat yang menyebut "alamat" tanpa janji TIDAK terkena.
 */
const ALAMAT_DIUMUMKAN_RE = new RegExp([
  String.raw`\balamat\b[^.!?\n]{0,60}\b(?:akan|segera|nanti)\b[^.!?\n]{0,30}\b(?:sertakan|disertakan|kirim|dikirim|kirimkan|dikirimkan|lampirkan|dilampirkan|cantumkan|dicantumkan|berikan|diberikan|sampaikan|disampaikan|tambahkan|ditambahkan)\b`,
  String.raw`\b(?:akan|segera|nanti)\b[^.!?\n]{0,30}\b(?:sertakan|disertakan|kirim|dikirim|kirimkan|dikirimkan|lampirkan|dilampirkan|cantumkan|dicantumkan|berikan|diberikan|sampaikan|disampaikan|tambahkan|ditambahkan)\b[^.!?\n]{0,40}\balamat\b`,
].join("|"), "i");
export function checkAlamatDiumumkan(text: string): { ok: true } | { ok: false; rule: "alamat_diumumkan" } {
  for (const s of splitSentences(text)) if (ALAMAT_DIUMUMKAN_RE.test(s)) return { ok: false, rule: "alamat_diumumkan" };
  return { ok: true };
}

// Untuk dokumentasi/tes: daftar kelompok yang dikenali.
export const KNOWN_GROUPS: readonly GroupKey[] = Object.keys(GROUP_RES) as GroupKey[];
