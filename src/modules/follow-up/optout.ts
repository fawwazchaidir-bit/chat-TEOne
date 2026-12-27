/**
 * Deteksi opt-out pelanggan (Tahap 6 PR B1; D-61; ADR-0046). Modul DAUN MURNI: tanpa DB/env. Dipakai `onCustomerMessageIngested` (hooks.ts) untuk pesan pelanggan masuk.
 *
 * Prinsip (D-61, "daftar kata usulan default yang sempit, dapat diubah tanpa kode, dengan tes negatif"): kesalahan yang LEBIH MAHAL adalah menuduh pelanggan berhenti padahal tidak
 * ("tidak mau stop belajar", "bus stop", "kenapa harus berhenti"), karena opt-out mematikan follow-up secara permanen sampai admin mencabutnya. Karena itu pencocokan SENGAJA SEMPIT:
 * seluruh pesan (setelah normalisasi) harus berupa SATU frasa dari daftar, boleh diapit paling banyak 3 KATA pengisi sopan santun dari daftar kecil tertutup ("terima kasih" dihitung dua kata). BUKAN pencocokan
 * substring bebas dan BUKAN pencocokan kata kunci di mana pun dalam kalimat. Daftar frasa bawaan (D-61) TIDAK diubah oleh perluasan pengisi.
 *
 * BATAS JUJUR (ASUMSI D-61; T6-R3): yang TIDAK terdeteksi otomatis, dan karena itu pelanggan masih bisa menerima satu follow-up sebelum admin menandai opt-out manual dari inbox:
 *  (1) pesan lebih panjang/berbelit ("saya sudah tidak ingin dihubungi lagi ya") dan pengisi lebih dari 3 kata ("tolong mohon stop ya kak");
 *  (2) kata pengisi di luar daftar tertutup (mis. "stop kok", "stop banget", "stop bro") dan permintaan dengan objek ("stop kirim pesan", "berhenti kirim pesan", "tolong jangan kirim pesan lagi", "jangan hubungi saya lagi");
 *  (3) singkatan, ejaan variasi, dan pemanjangan huruf ("jgn kirim lagi", "setop", "stooop", "unsubscribe") serta pengulangan ("stop stop");
 *  (4) bahasa selain Indonesia. Frasa tambahan dapat ditambahkan admin lewat pengaturan tanpa mengubah kode; pesan pendek yang memuat stop/berhenti namun tidak cocok persis TIDAK menjadi opt-out otomatis.
 * Daftar pengisi diperluas (T6-R3) dengan: ok, oke, iya, iyaa, udah, sudah, deh, dulu, nih. Batas ini harus tertulis di ADR-0047 §3 dan panduan operator.
 *
 * Opt-out tidak mematikan AI dan tidak mengirim pesan konfirmasi (D-61); itu urusan pemanggil, bukan berkas ini.
 */

/** Pesan lebih panjang dari ini tidak mungkin berupa "satu frasa + beberapa kata pengisi" dan langsung ditolak (juga membatasi biaya normalisasi untuk teks yang sangat panjang). */
const MAX_OPTOUT_MESSAGE_CHARS = 500;

/** Kata pengisi sopan santun/percakapan yang boleh mengapit frasa (paling banyak `MAX_FILLERS` KATA). "terima kasih" berurutan dikenali sebagai pengisi dan dihitung DUA kata (dua token), sama dengan kata lain. */
const FILLERS: ReadonlySet<string> = new Set([
  "ya", "yaa", "dong", "kak", "kakak", "tolong", "mohon", "please", "pak", "bu", "min", "admin", "sekarang", "aja", "saja", "makasih",
  "ok", "oke", "iya", "iyaa", "udah", "sudah", "deh", "dulu", "nih", // T6-R3
]);
const MAX_FILLERS = 3;

/**
 * Normalisasi untuk pencocokan: NFKD lalu buang tanda diakritik (bentuk lebar penuh dan beraksen menjadi ASCII-nya), huruf kecil, karakter lebar nol dibuang, SEMUA yang bukan huruf/angka
 * (tanda baca, emoji, simbol) menjadi spasi, spasi dirapatkan dan dipangkas. Idempoten. Teks tanpa huruf/angka (kosong, emoji saja) menjadi "".
 */
export function normalizeForOptOut(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .replace(/[\u200b-\u200d\u2060\ufeff]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** Jumlah KATA pengisi pada deret kata, atau null bila ada kata yang BUKAN pengisi. "terima kasih" berurutan sah sebagai pengisi dan dihitung dua kata (satu per token). */
function fillerCount(tokens: readonly string[]): number | null {
  let n = 0;
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i] === "terima" && tokens[i + 1] === "kasih") { n += 2; i++; continue; }
    if (!FILLERS.has(tokens[i]!)) return null;
    n++;
  }
  return n;
}

const sameAt = (tokens: readonly string[], i: number, phrase: readonly string[]) => phrase.every((w, k) => tokens[i + k] === w);

/**
 * Frasa dari `phrases` (persis seperti tertulis di daftar, untuk dicatat sebagai pemicu) bila SELURUH pesan = frasa itu, atau frasa + paling banyak 3 kata pengisi di awal/akhir;
 * selain itu `null`. Frasa dinormalisasi dengan fungsi yang sama dengan pesan. Frasa kosong (setelah normalisasi) diabaikan. Bila lebih dari satu frasa cocok, frasa PERTAMA pada daftar yang dikembalikan.
 */
export function detectOptOutPhrase(text: string, phrases: readonly string[]): string | null {
  if (typeof text !== "string" || text.length === 0 || text.length > MAX_OPTOUT_MESSAGE_CHARS) return null;
  const norm = normalizeForOptOut(text);
  if (norm === "") return null;
  const tokens = norm.split(" ");
  for (const raw of phrases) {
    const phrase = normalizeForOptOut(raw);
    if (phrase === "") continue;
    const p = phrase.split(" ");
    if (tokens.length < p.length || tokens.length > p.length + MAX_FILLERS) continue; // paling banyak `MAX_FILLERS` kata pengisi (setiap token pengisi dihitung satu, "terima kasih" dua)
    for (let i = 0; i + p.length <= tokens.length; i++) {
      if (!sameAt(tokens, i, p)) continue;
      // Awalan dan akhiran dihitung TERPISAH: "terima" di awalan dan "kasih" di akhiran bukan satu pengisi "terima kasih" yang mengapit frasa.
      const before = fillerCount(tokens.slice(0, i));
      const after = fillerCount(tokens.slice(i + p.length));
      if (before !== null && after !== null && before + after <= MAX_FILLERS) return raw;
    }
  }
  return null;
}
