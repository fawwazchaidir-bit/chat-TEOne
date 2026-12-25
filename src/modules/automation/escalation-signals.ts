/**
 * Penanda DETERMINISTIK permintaan manusia dan kebutuhan kelompok/lembaga (G4I-05; ADR-0042), perluasan pola U7-01 (`complaint-signals.ts`, ADR-0037). Pembatasan dijalankan aplikasi, bukan hanya teks prompt (AGENTS §8):
 * bila pesan pelanggan yang SEDANG dijawab memuat penanda yang kuat, KODE yang menentukan eskalasi dan alasannya, walau model memutuskan `jawab` atau memilih alasan "lemah".
 *
 * Tiga kategori (prioritas bila lebih dari satu: `lead_b2b` > `keluhan` > `minta_manusia`; yang lebih atas menentukan tim tujuan dan pengantar, mis. kelompok yang minta bicara dengan admin tetap ke Tim Kemitraan, D-20):
 *  - `lead_b2b` (D-20: kelompok / lembaga / ≥ 5 peserta → Tim Kemitraan): jumlah ≥ `GROUP_MIN_PARTICIPANTS` orang yang hendak mendaftar/dilatih, rombongan/kelompok, in-house, atas nama lembaga ("untuk perusahaan kami"),
 *    atau "seluruh karyawan kami" YANG DISERTAI kata maksud ("kami butuh pelatihan untuk seluruh karyawan kami"; frasa polos tanpa kata maksud TIDAK dihitung).
 *  - `keluhan`: penanda U7-01 (`detectComplaintMarkers`). Pada jalur PAKSA (model memutuskan `jawab`) hanya subset penanda KUAT yang memaksa (`COMPLAINT_FORCE_IDS`); semua penanda U7-01 tetap
 *    menaikkan alasan LEMAH pada keputusan yang sudah eskalasi (perilaku U7-01, tidak diubah).
 *  - `minta_manusia`: pelanggan meminta berbicara/dihubungkan dengan manusia/admin/CS ("mau bicara dengan admin", "bukan bot", "sambungkan ke admin").
 *
 * Prinsip (sama dengan U7-01): penanda sengaja SEMPIT; positif palsu lebih merugikan daripada permintaan yang lolos ke jalur lama (model). Permintaan manusia memerlukan KATA PERMINTAAN ("mau/minta/bisa/tolong…") atau perintah
 * ("sambungkan ke…"); menyebut "admin" saja ("admin pendaftarannya buka jam berapa?") bukan permintaan. Sasaran permintaan (`TARGET`) hanya pihak TE One yang jelas (manusia, orang asli/sungguhan/langsung, admin, CS, petugas, operator,
 * tim kemitraan/admisi/…, penanggung jawab); peran generik (atasan, pimpinan, manajer, staf, pegawai, karyawan, konsultan, "tim"/"orang" polos) TIDAK dihitung karena lazim menunjuk pihak milik pelanggan. Sasaran yang diikuti
 * "saya/kami/kita/sendiri/kantor/perusahaan" milik pelanggan, bukan permintaan; kata kerja serah/teruskan/oper/… dengan subjek orang pertama ("nanti saya oper ke admin") juga bukan permintaan. Partikel tanya "bisa/boleh/mau/ada/apa gak|ga|nggak"
 * bukan negasi. "program/mesin/otomatis" BUKAN sinonim bot (pelanggan yang menolak sebuah PROGRAM tidak dieskalasi).
 * Jumlah hanya dihitung bila disebut bersama kata orang ("12 orang", "dua belas peserta"), bukan satuan lain ("12 jam pelajaran"), dan diabaikan bila membahas kapasitas kelas, riwayat lampau, atau topik materi. Setiap penanda punya PENJAGA
 * (negasi, lampau, pihak ketiga/topik pelatihan, kapasitas, porsi/layanan).
 * Teks dipotong 1500 karakter per pesan SEBELUM diproses, dinormalisasi (`prepComplaintText` + ejaan informal tambahan) lalu dipecah per klausa; pola berbatas panjang (tanpa kuantifikator tak terbatas bersarang).
 * Keluaran = daftar ID penanda (bukan isi chat); ID itulah yang dicatat di audit (AGENTS §9). Heuristik daftar kata, BUKAN pemahaman bahasa: batasnya di ADR-0042 §6.
 */
import type { EscalationReason } from "@/modules/ai-agents";
import { COMPLAINT_OVERRIDABLE, detectComplaintMarkers, prepComplaintText, type ComplaintMarkerId, type ReasonReconciliation } from "./complaint-signals";

/** D-20 (Diputuskan, 28 Nov 2026): kelompok / lembaga / ≥ 5 peserta → Tim Kemitraan. Angka 5 berasal dari keputusan itu, bukan asumsi. */
export const GROUP_MIN_PARTICIPANTS = 5;

export const HUMAN_MARKER_IDS = ["bicara_manusia", "hubungkan_admin", "bukan_bot", "dilayani_manusia"] as const;
export type HumanMarkerId = (typeof HUMAN_MARKER_IDS)[number];
export const GROUP_MARKER_IDS = ["peserta_banyak", "kelompok", "in_house", "untuk_lembaga", "lembaga_banyak"] as const;
export type GroupMarkerId = (typeof GROUP_MARKER_IDS)[number];

const MAX_TEXT = 1500;
/** Ejaan informal tambahan (hanya untuk pencocokan; tidak pernah dikeluarkan). Dijalankan SESUDAH `prepComplaintText`. */
const ABBREV2: ReadonlyArray<[RegExp, string]> = [
  [/\b(?:mw|mo|pengen|pingin|pgn|pngn|pgen)\b/g, "mau"], [/\b(?:bkn|bukn)\b/g, "bukan"], [/\bjgn\b/g, "jangan"], [/\b(?:dgn|dg)\b/g, "dengan"], [/\b(?:utk|untk)\b/g, "untuk"], [/\b(?:org|orng)\b/g, "orang"],
  [/\b(?:ngomong|bicr|berbicara|berbincang|bicarakan|ngobrol)\b/g, "bicara"], [/\b(?:telpon|menelpon|telfon|telefon)\b/g, "telepon"], [/\bsm\b/g, "sama"], [/\b(?:krywn|karyawn)\b/g, "karyawan"], [/\bpgw\b/g, "pegawai"],
  [/\badm\b/g, "admin"], [/\b(?:inhouse|in\s+house)\b/g, "in-house"], [/\b(?:tdk|tdak|nggak|ngga|gak|enggak|ga|gk|gx|tak)\b/g, "tidak"],
];
/**
 * Partikel tanya informal BUKAN negasi (F3, tinjauan 25 Des 2026): "bisa gak daftar 12 orang?", "bisa ga ngomong sama CS", "ada diskon gak kalau daftar 10 orang?", "boleh nggak telepon admin?".
 * Dibuang SEBELUM "gak/ga/nggak/…" dipetakan ke "tidak" (jika tidak, penjaga negasi menolak permintaan yang jelas). Dua bentuk: (1) tepat sesudah kata tanya bisa/boleh/mau/apa (paling banyak SATU kata di antaranya)
 * atau "ada" (paling banyak DUA kata di antaranya); kata sambung/penjelas di antaranya menggagalkan pelindung ("mau ikut tapi gak bisa" tetap negasi); (2) tepat sebelum "?" ("…, ya gak?").
 * Negasi sungguhan ("gak bisa bicara dengan admin", "ga mau sama bot") tidak berubah: partikel di depan kata kerja, bukan sesudah kata tanya.
 */
const NEG_INFORMAL = String.raw`(?:nggak|ngga|enggak|gak|ga|gk|gx)`;
const Q_WORD = String.raw`(?!(?:tapi|tetapi|namun|karena|kalau|jika|yang|dan|atau|kok|kenapa|mengapa)\b)\w{1,12}`;
const Q_PARTICLE_RE = new RegExp(String.raw`\b((?:bisa|bisakah|boleh|bolehkah|mau|apa|adakah)(?:\s{1,2}${Q_WORD}){0,1}|ada(?:\s{1,2}${Q_WORD}){0,2})\s{1,2}${NEG_INFORMAL}\b`, "gu");
const Q_TAIL_RE = new RegExp(String.raw`\s{0,2}\b${NEG_INFORMAL}\s{0,2}(?=\?)`, "gu");
const prep = (raw: string): string => {
  let t = prepComplaintText(raw.slice(0, MAX_TEXT)).replace(/(\d)(?=[a-z])/g, "$1 ");
  t = t.replace(Q_PARTICLE_RE, "$1").replace(Q_TAIL_RE, "");
  for (const [re, to] of ABBREV2) t = t.replace(re, to);
  return t;
};
const clausesOf = (raw: string): string[] => prep(raw).split(/[.!?\n;,]+/u).map((c) => c.trim()).filter((c) => c !== "");

// ── Kosakata ──
/** Sasaran yang diikuti kata kepemilikan pelanggan ("admin kami", "tim marketing kami", "cs kantor") = pihak milik pelanggan, bukan permintaan. Pengaman ini bagian dari TARGET: alternatif yang lebih pendek TIDAK ada, jadi tidak dapat dilewati lewat backtracking. */
const OWNED = String.raw`(?!\s{1,2}(?:saya|kami|kita|aku|sendiri|kantor|perusahaan)\b)`;
/**
 * Sasaran permintaan = pihak TE One yang jelas. Peran generik (atasan, pimpinan, manajer, staf, pegawai, karyawan, konsultan, "tim"/"orang" polos) SENGAJA tidak ada: lazim menunjuk pihak milik pelanggan
 * ("diskusi dulu dengan atasan saya"). "orang" hanya dengan penegas (asli/sungguhan/langsung/beneran/betulan/nyata); "tim" hanya dengan nama tim yang dikenal.
 */
const TARGET = String.raw`(?:(?:manusia|orang(?:nya)?\s{1,2}(?:asli|sungguhan|langsung|beneran|betulan|nyata)|admin(?:nya)?|cs|customer\s{1,2}service|petugas|operator|tim\s{1,2}(?:kemitraan|admisi|keuangan|finance|marketing|sales|hotline|support|layanan)|penanggung\s{1,2}jawab)(?:nya)?\b${OWNED})`;
const REQ_RE = /\b(?:mau|ingin|minta|boleh|bisa|bisakah|bolehkah|tolong|perlu|butuh|harap|mohon|silakan|silahkan|lebih\s{1,2}suka|lebih\s{1,2}baik|maunya|sebaiknya)\b/u;
/** Negasi permintaan: "tidak perlu bicara dengan admin", "jangan dihubungkan ke admin". */
const NEG_REQ_RE = /\b(?:tidak|jangan)\b/u;
const PAST_RE = /\b(?:telah|pernah|dulu|tadi|kemarin|barusan|sebelumnya|sempat|tahun\s{1,2}lalu|bulan\s{1,2}lalu|minggu\s{1,2}lalu|waktu\s{1,2}itu|angkatan\s{1,2}lalu|batch\s{1,2}lalu)\b/u;
/** Subjek pihak ketiga yang meminta ("tamu hotel minta bicara dengan manajer"): bukan permintaan pelanggan ini. */
const THIRD_SUBJ_RE = /\b(?:pelanggan|customer|konsumen|tamu|pasien|klien|peserta|murid|siswa|anak|teman|suami|istri|penumpang|pengunjung|pembeli)\w{0,4}\s{1,2}(?:\w{1,12}\s{1,2}){0,2}(?:mau|ingin|minta|butuh|perlu|bisa)\b/u;
const FIRST_RE = /\b(?:saya|kami|aku|kita)\b/u;
/** Topik/materi pelatihan ("cara menangani tamu yang minta bicara dengan manajer") tanpa orang pertama. */
const TRAIN_TOPIC_RE = /\b(?:pelatihan|training|materi|modul|kurikulum|workshop|kelas|silabus|bahasan)\b/u;
const TOPIK_CARA_RE = /\b(?:cara|teknik|tips|materi|modul|metode|bagaimana|gimana|strategi)\s{1,2}(?:\w{1,15}\s{1,2}){0,2}(?:melatih|membimbing|mengajar|menangani|melayani|mengelola|memimpin|menghadapi|mengatasi|memotivasi)\b/u;

// ── minta_manusia ──
const VERB_HUMAN = String.raw`(?:bicara|telepon|menelepon|call|video\s{1,2}call|chat|konsultasi|berkonsultasi|diskusi|berdiskusi|ketemu|bertemu)`;
const BICARA_RE = new RegExp(String.raw`\b${VERB_HUMAN}\s{1,2}(?:(?:dengan|sama|ke|kepada|pada|langsung|seorang|pihak|salah\s{1,2}satu|satu)\s{1,2}){0,3}${TARGET}\b`, "u");
const HUBUNGKAN_RE = new RegExp(String.raw`\b(?:sambungkan|hubungkan|alihkan|teruskan|oper|disambungkan|dihubungkan|dialihkan|diteruskan|dioper|dilimpahkan|limpahkan|serahkan|diserahkan)\s{1,2}(?:(?:saya|kami|aku|chat|ini|pesan|percakapan|obrolan|keluhan|masalah|pertanyaan|hal|permintaan)\s{1,2}){0,3}(?:ke|kepada|pada|dengan|sama|oleh)\s{1,2}(?:pihak\s{1,2})?${TARGET}\b`, "u");
/** Hanya kata yang jelas berarti bot. `program`/`mesin`/`otomatis`/`sistem` BUKAN sinonim ("tidak mau ikut program yang online" menolak sebuah PROGRAM, bukan bot): F1 tinjauan 25 Des 2026. */
const BOT = String.raw`(?:bot|robot|chatbot|chat\s{1,2}bot|ai)`;
const BUKAN_BOT_RE = new RegExp(String.raw`\b(?:mau|ingin|minta|maunya|butuh|perlu|lebih\s{1,2}suka|tolong)\b(?:\s{1,2}\w{1,12}){0,5}?\s{1,2}(?:bukan|jangan|tanpa)\s{1,2}(?:(?:dengan|sama|oleh)\s{1,2})?${BOT}\b|\b(?:tidak\s{1,2}(?:mau|suka|usah|perlu))\s{1,2}(?:\w{1,12}\s{1,2}){0,2}${BOT}\b`, "u");
const DILAYANI_RE = new RegExp(String.raw`\b(?:dibalas|dijawab|dilayani|ditangani|dibantu|dihandle|dihendel|ditanggapi|dikonfirmasi)\s{1,2}(?:langsung\s{1,2})?(?:oleh|sama|dengan)\s{1,2}(?:\w{1,10}\s{1,2}){0,1}${TARGET}\b`, "u");

/** Kata kerja AKTIF/perintah yang bersubjek orang pertama berarti pelanggan sendiri yang meneruskan ("nanti saya oper ke admin", "kami serahkan ke tim marketing"): bukan permintaan. Bentuk pasif (di-) tetap permintaan ("saya minta dihubungkan ke admin"). */
const ACTIVE_FORWARD_RE = /^(?:sambungkan|hubungkan|alihkan|teruskan|oper|limpahkan|serahkan)\b/u;
const FIRST_PRONOUN_G = /\b(?:saya|kami|aku|kita)\b/gu;
/** Ada subjek orang pertama sebelum kata kerja aktif TANPA kata permintaan di antaranya ("saya teruskan" ya; "saya minta teruskan" tidak, itu permintaan). */
function selfForwards(c: string, verbIndex: number, verb: string): boolean {
  if (!ACTIVE_FORWARD_RE.test(verb)) return false;
  const pre = c.slice(0, verbIndex);
  let last: RegExpMatchArray | undefined;
  for (const m of pre.matchAll(FIRST_PRONOUN_G)) last = m;
  if (!last) return false;
  return !REQ_RE.test(pre.slice(last.index! + last[0].length));
}
/** Topik/program pelatihan di antara negasi dan kata "ai" ("tidak mau ikut pelatihan AI") = menolak sebuah topik, bukan menolak dilayani bot. */
const BOT_TOPIC_RE = /\b(?:pelatihan|training|kelas|workshop|kursus|materi|modul|program|sertifikasi|belajar|bimtek|seminar|webinar|jurusan|kuliah)\b/u;

function humanClause(c: string): HumanMarkerId[] {
  if ((THIRD_SUBJ_RE.test(c) && !FIRST_RE.test(c)) || TOPIK_CARA_RE.test(c) || (TRAIN_TOPIC_RE.test(c) && !FIRST_RE.test(c))) return [];
  const out: HumanMarkerId[] = [];
  const bicara = BICARA_RE.exec(c);
  if (bicara && REQ_RE.test(c.slice(0, bicara.index)) && !NEG_REQ_RE.test(c.slice(0, bicara.index)) && !PAST_RE.test(c.slice(0, bicara.index))) out.push("bicara_manusia");
  const hub = HUBUNGKAN_RE.exec(c);
  if (hub && !NEG_REQ_RE.test(c.slice(0, hub.index)) && !PAST_RE.test(c.slice(0, hub.index)) && !selfForwards(c, hub.index, hub[0])) out.push("hubungkan_admin");
  const bb = BUKAN_BOT_RE.exec(c);
  if (bb && !PAST_RE.test(c.slice(0, bb.index)) && !BOT_TOPIC_RE.test(bb[0])) out.push("bukan_bot"); // "tidak mau dilayani bot" memuat negasi dalam polanya sendiri
  const dl = DILAYANI_RE.exec(c);
  if (dl && REQ_RE.test(c.slice(0, dl.index)) && !NEG_REQ_RE.test(c.slice(0, dl.index)) && !PAST_RE.test(c.slice(0, dl.index))) out.push("dilayani_manusia");
  return out;
}

// ── lead_b2b ──
const WORD_NUM = String.raw`(?:(?:dua|tiga|empat|lima|enam|tujuh|delapan|sembilan)\s{1,2}(?:belas|puluh)|sebelas|sepuluh|sembilan|delapan|tujuh|enam|lima|seratus|puluhan|belasan|ratusan|ribuan|lusinan)`;
const PERSON = String.raw`(?:orang|peserta|pegawai|karyawan|staf|staff|anggota|siswa|murid|guru|dosen|mahasiswa|personel|personil|pax|teman|rekan|tenaga\s{1,2}\w{3,12}|petugas|kader|relawan|santri|pengurus|pengajar|instruktur|koki|chef|tim)`;
const COUNT_PERSON_G = new RegExp(String.raw`\b(\d{1,5}|${WORD_NUM})\s{0,2}${PERSON}(?:nya)?\b(?!\s{1,2}(?:tua|lain|rumah|tamu|pelanggan|customer|konsumen|pasien|klien|penumpang|pengunjung|pembeli)\b)`, "gu");
const BER_N_RE = /\bber(lima|enam|tujuh|delapan|sembilan|sepuluh)\b/u;
const WORD_VAL: Record<string, number> = { sebelas: 11, sepuluh: 10, sembilan: 9, delapan: 8, tujuh: 7, enam: 6, lima: 5, seratus: 100, puluhan: 20, belasan: 12, ratusan: 200, ribuan: 2000, lusinan: 12 };
const UNIT: Record<string, number> = { dua: 2, tiga: 3, empat: 4, lima: 5, enam: 6, tujuh: 7, delapan: 8, sembilan: 9 };
function countValue(s: string): number {
  if (/^\d+$/.test(s)) return Number.parseInt(s, 10);
  const m = /^(dua|tiga|empat|lima|enam|tujuh|delapan|sembilan)\s+(belas|puluh)$/.exec(s);
  if (m) return m[2] === "belas" ? 10 + UNIT[m[1]!]! : 10 * UNIT[m[1]!]!;
  return WORD_VAL[s] ?? 0;
}
const ENROLL_RE = /\b(?:daftar|mendaftar|mendaftarkan|daftarkan|registrasi|ikut|ikutkan|mengikutkan|mengikuti|kirim|mengirim|mengirimkan|utus|mengutus|berminat|tertarik|booking|memesan|undang|mengundang)\b/u;
const TRAIN_RE = /\b(?:pelatihan|training|workshop|kelas|belajar|kursus|sertifikasi|ujikom|uji\s{1,2}kompetensi|bimtek|melatih|latih|dilatih)\b/u;
const WANT_RE = /\b(?:mau|ingin|butuh|perlu|rencana|merencanakan|bisa|boleh|apakah|bisakah|bolehkah|paket|harga|biaya|tarif|diskon|penawaran|quotation|proposal)\b/u;
const PLURAL_US_RE = /\b(?:kami|kita)\b/u;
const NEG_GROUP_RE = /\b(?:tidak|jangan|bukan|batal|urung|belum)\b/u;
const CAPACITY_RE = /\b(?:kapasitas|maksimal|maksimum|maks|paling\s{1,2}banyak|kurang\s{1,2}dari|di\s{1,2}bawah|dibawah|biasanya|rata-rata|umumnya|per\s{1,2}(?:kelas|batch|sesi|angkatan)|tiap\s{1,2}(?:kelas|batch|sesi|angkatan)|setiap\s{1,2}(?:kelas|batch|sesi|angkatan)|satu\s{1,2}(?:kelas|batch)|isi\s{1,2}kelas|berapa\s{1,2}(?:orang|peserta))\b/u;
/** Porsi/layanan/tamu ("resep untuk 12 orang", "melayani 50 orang"): bukan peserta, kecuali ada kata pendaftaran/pelatihan. */
const SERVE_RE = /\b(?:melayani|menyajikan|memasak|masak|porsi|resep|menu|hidangan|konsumsi|nasi\s{1,2}kotak|catering|katering|menampung|tamu|pelanggan|customer|pengunjung|pembeli)\b/u;

const KELOMPOK_RE = /\b(?:kelompok|rombongan|berkelompok|berombongan|beramai-ramai|ramai-ramai|kolektif|massal)\b/u;
const KELOMPOK_TUGAS_RE = /\b(?:tugas|diskusi|kerja|belajar|sesi|latihan|praktik|praktek|dibagi|dibentuk)\s{1,2}(?:secara\s{1,2})?(?:berkelompok|kelompok)\b|\b(?:berkelompok|kelompok)\s{1,2}(?:diskusi|kerja|belajar)\b|\b(?:ada|adakah|apakah|apa)\s{1,2}(?:\w{1,12}\s{1,2}){0,2}(?:tugas|diskusi|sesi|latihan|praktik)\b/u;
const IN_HOUSE_RE = /\bin-house\b/u;
const IN_HOUSE_PHRASE_RE = /\b(?:pelatihan|training|workshop|kelas|bimtek|instruktur|trainer|narasumber|pengajar)\s{1,2}(?:\w{1,12}\s{1,2}){0,3}?(?:di|ke|datang\s{1,2}ke)\s{1,2}(?:kantor|tempat|lokasi|perusahaan|instansi|sekolah|kampus|dinas|hotel|resto|restoran|dapur|gedung|desa|kelurahan)\s{1,2}(?:kami|kita)\b|\b(?:datang|datangkan|kirim)\s{1,2}(?:\w{1,12}\s{1,2}){0,2}?(?:instruktur|trainer|narasumber|pengajar)\s{1,2}(?:ke|di)\s{1,2}(?:\w{1,12}\s{1,2}){0,2}?(?:kami|kita)\b/u;
const ORG = String.raw`(?:perusahaan|instansi|lembaga|dinas|sekolah|kampus|koperasi|yayasan|organisasi|kantor|pemda|pemkab|pemkot|desa|kelurahan|puskesmas|rumah\s{1,2}sakit|hotel|restoran|resto|usaha|umkm|bumn|bumd|komunitas|asosiasi|universitas|institut|politeknik|smk|sma|akademi|sppg|katering|catering)\w{0,4}`;
const UNTUK_LEMBAGA_RE = new RegExp(String.raw`\b(?:untuk|buat|bagi)\s{1,2}(?:kebutuhan\s{1,2})?(?:\w{1,12}\s{1,2}){0,1}?${ORG}\s{1,2}(?:\w{1,12}\s{1,2}){0,1}?(?:kami|kita)\b`, "u");
const STAFF = String.raw`(?:karyawan|pegawai|staf|staff|anggota|guru|dosen|siswa|murid|mahasiswa|pengurus|personel|tenaga\s{1,2}\w{3,12}|petugas|relawan|santri)`;
const LEMBAGA_BANYAK_RE = new RegExp(String.raw`\b(?:para|seluruh|semua|segenap|banyak|sebagian|puluhan|ratusan|belasan)\s{1,2}(?:\w{1,12}\s{1,2}){0,1}?${STAFF}\s{1,2}(?:\w{1,12}\s{1,2}){0,2}?(?:kami|kita|kantor|perusahaan|dinas|sekolah|koperasi|lembaga|instansi|yayasan|kampus|hotel|restoran|resto|usaha|desa|puskesmas|rumah\s{1,2}sakit|organisasi)\b|\b(?:seluruh|semua|segenap)\s{1,2}${STAFF}\b`, "u");

/** Jumlah peserta yang disebut pelanggan: nilai (untuk membandingkan) dan label apa adanya untuk ringkasan ("12" atau, untuk perkiraan, kata yang diketik: "puluhan"; tidak pernah dikarang menjadi angka). */
export type ParticipantCount = { value: number; label: string };
const APPROX_COUNT = new Set(["puluhan", "belasan", "ratusan", "ribuan", "lusinan"]);
const countLabel = (raw: string, v: number): string => (APPROX_COUNT.has(raw) ? raw : String(v));
type GroupHit = { id: GroupMarkerId; count?: ParticipantCount };

function groupClause(c: string): GroupHit[] {
  if (TOPIK_CARA_RE.test(c) || PAST_RE.test(c)) return [];
  const out: GroupHit[] = [];
  const enroll = ENROLL_RE.test(c), train = TRAIN_RE.test(c);
  const intent = enroll || train || WANT_RE.test(c);
  // peserta_banyak: jumlah ≥ D-20 + kata orang, dengan maksud mendaftar/dilatih (atau "kami/kita"); bukan kapasitas, bukan negasi, bukan porsi/layanan
  if (!CAPACITY_RE.test(c) && (!SERVE_RE.test(c) || enroll || train)) {
    let best: ParticipantCount | undefined;
    for (const m of c.matchAll(COUNT_PERSON_G)) {
      const v = countValue(m[1]!);
      if (v < GROUP_MIN_PARTICIPANTS) continue;
      if (NEG_GROUP_RE.test(c.slice(0, m.index))) continue;
      if ((intent || PLURAL_US_RE.test(c)) && (!best || v > best.value)) best = { value: v, label: countLabel(m[1]!, v) };
    }
    const ber = best ? null : BER_N_RE.exec(c);
    if (!best && ber && (enroll || train) && !NEG_GROUP_RE.test(c)) { const v = countValue(ber[1]!); best = { value: v, label: String(v) }; } // "kami berlima mau ikut"
    if (best) out.push({ id: "peserta_banyak", count: best });
  }
  if (KELOMPOK_RE.test(c) && (enroll || train || PLURAL_US_RE.test(c) || /\b(?:mau|ingin|butuh|perlu|rencana)\b/u.test(c)) && !KELOMPOK_TUGAS_RE.test(c) && !NEG_GROUP_RE.test(c)) out.push({ id: "kelompok" });
  if ((IN_HOUSE_RE.test(c) || IN_HOUSE_PHRASE_RE.test(c)) && !NEG_GROUP_RE.test(c)) out.push({ id: "in_house" });
  if (UNTUK_LEMBAGA_RE.test(c) && (enroll || train) && !NEG_GROUP_RE.test(c)) out.push({ id: "untuk_lembaga" });
  if (LEMBAGA_BANYAK_RE.test(c) && (enroll || train || /\b(?:mau|ingin|butuh|perlu|rencana)\b/u.test(c)) && !NEG_GROUP_RE.test(c)) out.push({ id: "lembaga_banyak" });
  return out;
}

/** ID penanda permintaan manusia pada pesan-pesan pelanggan yang SEDANG dijawab (unik, urutan tetap). Fungsi murni. */
export function detectHumanRequest(texts: readonly string[]): HumanMarkerId[] {
  const found = new Set<HumanMarkerId>();
  for (const t of texts) for (const c of clausesOf(t)) for (const id of humanClause(c)) found.add(id);
  return HUMAN_MARKER_IDS.filter((id) => found.has(id));
}
/** ID penanda kebutuhan kelompok/lembaga (D-20). Fungsi murni. */
export function detectGroupNeed(texts: readonly string[]): GroupMarkerId[] {
  const found = new Set<GroupMarkerId>();
  for (const t of texts) for (const c of clausesOf(t)) for (const h of groupClause(c)) found.add(h.id);
  return GROUP_MARKER_IDS.filter((id) => found.has(id));
}
/**
 * Jumlah peserta TERBESAR yang disebut pelanggan pada klausa yang memicu `peserta_banyak` (fakta yang SUDAH dihitung kode; tidak ditebak model). `null` bila tidak ada. Perkiraan ("puluhan") dilaporkan
 * sebagai kata yang diketik, bukan angka karangan. Dipakai ringkasan eskalasi paksa (F7); fungsi murni.
 */
export function largestParticipantCount(texts: readonly string[]): ParticipantCount | null {
  let best: ParticipantCount | null = null;
  for (const t of texts) for (const c of clausesOf(t)) for (const h of groupClause(c)) if (h.count && (!best || h.count.value > best.value)) best = h.count;
  return best;
}

export type EscalationSignals = { complaint: ComplaintMarkerId[]; human: HumanMarkerId[]; group: GroupMarkerId[] };
export type CodeEscalationReason = Extract<EscalationReason, "lead_b2b" | "keluhan" | "minta_manusia">;

export function detectEscalationSignals(texts: readonly string[]): EscalationSignals {
  return { complaint: detectComplaintMarkers(texts), human: detectHumanRequest(texts), group: detectGroupNeed(texts) };
}
/** Alasan menurut KODE dari penanda; prioritas `lead_b2b` > `keluhan` > `minta_manusia`; `null` bila tidak ada penanda. */
export function reasonFromSignals(s: EscalationSignals): CodeEscalationReason | null {
  if (s.group.length > 0) return "lead_b2b";
  if (s.complaint.length > 0) return "keluhan";
  if (s.human.length > 0) return "minta_manusia";
  return null;
}
/** Semua ID penanda (untuk audit; ID saja, bukan isi chat). ID unik lintas kategori. */
export const signalIds = (s: EscalationSignals): string[] => [...s.group, ...s.complaint, ...s.human];

/**
 * Penanda keluhan KUAT yang boleh MEMAKSA eskalasi saat model memutuskan `jawab` (F8, tinjauan 25 Des 2026): sesuatu yang seharusnya sudah diterima/berjalan tetapi belum (belum_terima, objek_belum, sudah_bayar_tapi,
 * jadwal_berubah_tanpa_info) atau komplain eksplisit (komplain). Penanda LEMAH (kecewa, tidak_dibalas, layanan_buruk, kok_belum, tidak_bisa_akses) disetel U7-01 hanya untuk MENAIKKAN alasan pada keputusan yang
 * sudah eskalasi; memakainya untuk membuang jawaban model memberi positif palsu ("responnya lama banget ya kak, tapi gapapa. Jadwal HACCP kapan?"). Pada keputusan `jawab` penanda lemah tidak memaksa apa pun.
 */
export const COMPLAINT_FORCE_IDS: ReadonlySet<ComplaintMarkerId> = new Set<ComplaintMarkerId>(["komplain", "belum_terima", "sudah_bayar_tapi", "objek_belum", "jadwal_berubah_tanpa_info"]);
/**
 * Subset penanda keluhan yang boleh memaksa. Pengecualian: `objek_belum` yang muncul BERSAMA `tidak_bisa_akses` dibaca sebagai kendala akses ("link zoom nya tidak bisa dibuka di HP saya, apa harus pakai laptop?": pola `objek_belum` ikut
 * cocok lewat kata "dibuka"), bukan barang yang belum diterima ⇒ dianggap lemah. Konsekuensinya (batas jujur ADR-0042 §6): "sertifikat belum dikirim" + "link tidak bisa dibuka" dalam SATU rentetan pesan tidak memaksa; model yang memutuskan.
 */
export function forcingComplaints(ids: readonly ComplaintMarkerId[]): ComplaintMarkerId[] {
  return ids.filter((id) => COMPLAINT_FORCE_IDS.has(id) && !(id === "objek_belum" && ids.includes("tidak_bisa_akses")));
}

export type ForcedEscalation = {
  reason: CodeEscalationReason; signals: EscalationSignals; ids: string[];
  /** Fakta yang SUDAH dihitung kode untuk ringkasan eskalasi (jumlah peserta terbesar yang disebut pelanggan, apa adanya); null bila tidak ada. Keputusan `jawab` tidak membawa blok data dari model. */
  jumlahPeserta: string | null;
};
/**
 * Model memutuskan `jawab`, tetapi pesan yang sedang dijawab memuat penanda kuat ⇒ KODE mengeskalasi dengan alasan yang benar (jawaban model dibuang, tidak pernah dikirim).
 * Penanda keluhan yang memaksa hanya subset kuat (`COMPLAINT_FORCE_IDS`). Mengembalikan `null` bila tidak ada penanda (jawaban berjalan normal).
 */
export function enforceEscalationForAnswer(pendingTexts: readonly string[]): ForcedEscalation | null {
  const all = detectEscalationSignals(pendingTexts);
  const signals: EscalationSignals = { ...all, complaint: forcingComplaints(all.complaint) };
  const reason = reasonFromSignals(signals);
  if (!reason) return null;
  const n = signals.group.includes("peserta_banyak") ? largestParticipantCount(pendingTexts) : null;
  return { reason, signals, ids: signalIds(signals), jumlahPeserta: n ? n.label : null };
}

export type UpgradedReason = { reason: EscalationReason | "tidak_dikenal"; overridden: boolean; modelReason: EscalationReason | "tidak_dikenal"; signals: EscalationSignals; ids: string[] };
/**
 * Model memutuskan `eskalasi` dengan alasan "lemah" (`COMPLAINT_OVERRIDABLE`: bantuan_pendaftaran/default/di_luar_knowledge/tidak dikenal) ⇒ naikkan ke alasan menurut penanda KODE (`lead_b2b` > `keluhan` > `minta_manusia`).
 * `rec` = hasil `reconcileEscalationReason` (U7-01, tidak diubah). Alasan pilihan model yang bukan "lemah" (mis. `tanya_identitas`, `komersial`, `waitlist`, `keluhan` pilihan model) TIDAK pernah ditimpa.
 */
export function upgradeWeakReason(rec: ReasonReconciliation, pendingTexts: readonly string[]): UpgradedReason {
  const none: UpgradedReason = { reason: rec.reason, overridden: rec.overridden, modelReason: rec.modelReason, signals: { complaint: rec.markers, human: [], group: [] }, ids: rec.markers };
  if (!COMPLAINT_OVERRIDABLE.has(rec.modelReason)) return none;
  const signals = detectEscalationSignals(pendingTexts);
  const reason = reasonFromSignals(signals);
  if (!reason) return none;
  return { reason, overridden: true, modelReason: rec.modelReason, signals, ids: signalIds(signals) };
}
