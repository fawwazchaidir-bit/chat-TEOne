/**
 * @tahap-6 PR B1 (ADR-0046; D-61) — unit MURNI deteksi opt-out pelanggan `optout.ts` (tanpa DB, tanpa jaringan). Pencocokan sengaja SEMPIT: seluruh pesan = satu frasa dari daftar
 * (boleh diapit paling banyak 3 KATA pengisi sopan santun; "terima kasih" dihitung dua kata), BUKAN pencarian kata di dalam kalimat. Banyak tes NEGATIF karena kesalahan yang mahal adalah menuduh pelanggan berhenti
 * padahal tidak (opt-out mematikan follow-up permanen sampai admin mencabutnya). Status = DIRANCANG sebagai bukti SIMULASI (fungsi murni); semua kalimat pelanggan di sini sintetis.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "@/modules/follow-up/constants";
import { detectOptOutPhrase, normalizeForOptOut } from "@/modules/follow-up/optout";

const PHRASES = DEFAULT_SETTINGS.optOutPhrases; // ["stop", "berhenti", "jangan kirim lagi"] (D-61)

describe("@tahap-6 opt-out: daftar kata bawaan sempit (D-61)", () => {
  it("bawaan = stop, berhenti, jangan kirim lagi (usulan default, ASUMSI D-61 sampai pemilik mengubahnya lewat pengaturan)", () => {
    expect([...PHRASES]).toEqual(["stop", "berhenti", "jangan kirim lagi"]);
  });
});

describe("@tahap-6 opt-out: normalizeForOptOut", () => {
  it("huruf kecil, tanda baca dan emoji dibuang, spasi dirapatkan", () => {
    expect(normalizeForOptOut("  STOP!!!  ")).toBe("stop");
    expect(normalizeForOptOut("Stop.")).toBe("stop");
    expect(normalizeForOptOut("jangan,   kirim\n\nlagi 🙏")).toBe("jangan kirim lagi");
    expect(normalizeForOptOut("jangan-kirim_lagi")).toBe("jangan kirim lagi");
    expect(normalizeForOptOut("🛑🛑")).toBe("");
    expect(normalizeForOptOut("")).toBe("");
    expect(normalizeForOptOut("   \n\t ")).toBe("");
  });

  it("diakritik disederhanakan, huruf lebar penuh menjadi ASCII, karakter lebar nol dibuang", () => {
    expect(normalizeForOptOut("stóp")).toBe("stop");
    expect(normalizeForOptOut("ＳＴＯＰ")).toBe("stop");
    expect(normalizeForOptOut("s\u200btop")).toBe("stop");
    expect(normalizeForOptOut("Berhénti")).toBe("berhenti");
  });

  it("angka dipertahankan dan fungsi idempoten", () => {
    expect(normalizeForOptOut("stop 123")).toBe("stop 123");
    for (const t of ["STOP!!", "jangan kirim lagi dong 🙏", "stóp", "a  b"]) expect(normalizeForOptOut(normalizeForOptOut(t))).toBe(normalizeForOptOut(t));
  });
});

describe("@tahap-6 opt-out: detectOptOutPhrase — kasus POSITIF", () => {
  const positives: [string, string][] = [
    ["stop", "stop"], ["Stop.", "stop"], ["STOP kak", "stop"], ["berhenti ya", "berhenti"], ["jangan kirim lagi dong", "jangan kirim lagi"], ["tolong stop", "stop"],
    ["STOP!!!", "stop"], ["ＳＴＯＰ", "stop"], ["stóp", "stop"], ["Berhenti", "berhenti"], ["berhenti aja", "berhenti"], ["stop saja", "stop"], ["stop terima kasih", "stop"],
    ["stop 🙏", "stop"], ["Jangan kirim lagi ya kak", "jangan kirim lagi"], ["mohon berhenti ya", "berhenti"], ["admin stop dong", "stop"], ["ya stop kak", "stop"],
    ["Stop, makasih", "stop"], ["stop\n", "stop"], ["s\u200btop", "stop"], ["Jangan  kirim   lagi!", "jangan kirim lagi"], ["tolong berhenti sekarang", "berhenti"],
    ["terima kasih, berhenti ya", "berhenti"],
    // T6-R3: pengisi percakapan umum ditambahkan (ok, oke, iya, iyaa, udah, sudah, deh, dulu, nih) dan batas dinaikkan menjadi 3 kata pengisi.
    ["stop saja ya kak", "stop"], ["ok stop", "stop"], ["oke stop dong", "stop"], ["iya berhenti", "berhenti"], ["iyaa stop ya", "stop"], ["udah stop", "stop"], ["sudah berhenti", "berhenti"],
    ["stop deh", "stop"], ["stop dulu", "stop"], ["stop nih kak", "stop"], ["Ok, jangan kirim lagi ya kak", "jangan kirim lagi"], ["tolong stop aja ya", "stop"], ["terima kasih stop", "stop"],
  ];
  for (const [text, phrase] of positives) {
    it(JSON.stringify(text), () => { expect(detectOptOutPhrase(text, PHRASES)).toBe(phrase); });
  }
});

describe("@tahap-6 opt-out: detectOptOutPhrase — kasus NEGATIF wajib (bukan opt-out; tidak boleh mematikan follow-up)", () => {
  const negatives = [
    "tidak mau stop belajar", "kapan berhenti kerja", "jangan kirim lagi nanti ya tapi saya mau daftar", "stop di mana ya lokasinya", "bus stop", "saya berhenti di semester 3",
    "kenapa harus berhenti", "jangan lupa kirim lagi infonya", "stoping", "", "🙂", "Berhenti? apa maksudnya",
    "tolong jangan berhenti", "tidak berhenti", "non-stop", "stop motion", "stopp", "berhentilah", "jangan kirim", "kirim lagi", "jangan kirim lagi dulu nanti kabari saya",
    "stop stop", "stop berhenti", "stop dulu ya saya sedang rapat", "apa itu stop", "saya mau berhenti merokok, ada pelatihannya?", "kenapa follow up berhenti",
    "tolong mohon stop ya kak", // 4 kata pengisi > 3
    "terima kasih stop ya kak", // "terima kasih" dihitung 2 kata + ya + kak = 4 kata pengisi > 3 (tetap negatif walau batas naik menjadi 3)
    "terima stop kasih", // "terima" dan "kasih" terpisah oleh frasa bukan satu pengisi
    "oke", "ya", "👍", "123", "stop 3 hari",
    // T6-R3: negatif baru untuk pengisi baru (ok, oke, iya, udah, sudah, deh, dulu, nih): kata lain yang BUKAN pengisi tetap membuat pesan bukan opt-out.
    "ok stop di mana lokasinya", "oke tidak mau stop belajar", "iya bus stop", "udah stop belum", "sudah berhenti kerja", "ok berhenti merokok", "dulu saya berhenti kuliah", "iya kapan berhenti kerja",
    "ok iya stop ya kak", // ok + iya + ya + kak = 4 kata pengisi > 3
    "stop saja ya kak dong", // saja + ya + kak + dong = 4 kata pengisi > 3
    "sudah stop dulu ya kak", // sudah + dulu + ya + kak = 4 kata pengisi > 3
    "nih stop motion", "deh stop kontak",
  ];
  it("jumlah kasus negatif ≥ 12", () => { expect(negatives.length).toBeGreaterThanOrEqual(12); });
  for (const text of negatives) {
    it(JSON.stringify(text), () => { expect(detectOptOutPhrase(text, PHRASES)).toBeNull(); });
  }

  it("pesan sangat panjang tidak pernah cocok walau diawali frasa (batas 500 karakter; bukan pencarian dalam teks panjang)", () => {
    expect(detectOptOutPhrase("stop" + " ".repeat(600), PHRASES)).toBeNull();
    expect(detectOptOutPhrase("stop " + "x".repeat(600), PHRASES)).toBeNull();
    expect(detectOptOutPhrase("stop" + " ".repeat(100), PHRASES)).toBe("stop"); // spasi berlebih di bawah batas tetap = "stop"
  });

  it("frasa harus utuh dan berurutan: 'jangan lupa kirim lagi' bukan 'jangan kirim lagi'; sebagian frasa tidak cukup", () => {
    expect(detectOptOutPhrase("jangan lupa kirim lagi", PHRASES)).toBeNull();
    expect(detectOptOutPhrase("kirim lagi jangan", PHRASES)).toBeNull();
    expect(detectOptOutPhrase("jangan kirim", PHRASES)).toBeNull();
  });
});

describe("@tahap-6 opt-out: daftar frasa dapat diubah tanpa kode", () => {
  it("daftar kustom dipakai, daftar bawaan tidak ikut berlaku; frasa dinormalisasi dengan fungsi yang sama; yang dikembalikan = frasa persis seperti tertulis di daftar", () => {
    expect(detectOptOutPhrase("Batal langganan ya", ["batal langganan"])).toBe("batal langganan");
    expect(detectOptOutPhrase("stop", ["batal langganan"])).toBeNull();
    expect(detectOptOutPhrase("stop", ["  Stop!  "])).toBe("  Stop!  ");
    expect(detectOptOutPhrase("BERHÉNTI dong", ["Berhenti"])).toBe("Berhenti");
  });

  it("daftar kosong atau berisi frasa kosong tidak pernah cocok (tidak cocok dengan pesan kosong atau emoji)", () => {
    expect(detectOptOutPhrase("stop", [])).toBeNull();
    expect(detectOptOutPhrase("stop", ["", "   ", "!!!"])).toBeNull();
    expect(detectOptOutPhrase("", [""])).toBeNull();
    expect(detectOptOutPhrase("🛑", ["", "🛑"])).toBeNull();
  });

  it("beberapa frasa cocok: frasa PERTAMA pada daftar yang dikembalikan", () => {
    expect(detectOptOutPhrase("stop ya", ["stop", "stop ya"])).toBe("stop");
    expect(detectOptOutPhrase("stop ya", ["stop ya", "stop"])).toBe("stop ya");
  });

  it("frasa yang sendiri mengandung kata pengisi tetap dikenali (daftar kustom 'jangan ganggu aku')", () => {
    expect(detectOptOutPhrase("jangan ganggu aku dong", ["jangan ganggu aku"])).toBe("jangan ganggu aku");
    expect(detectOptOutPhrase("jangan ganggu", ["jangan ganggu aku"])).toBeNull();
  });
});

describe("@tahap-6 optout.ts: modul daun murni", () => {
  const src = readFileSync("src/modules/follow-up/optout.ts", "utf8");
  const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\s\/\/ .*$/gm, "");
  it("tanpa impor apa pun (tanpa DB/env/jaringan) dan tanpa pencocokan substring bebas pada pesan", () => {
    expect([...code.matchAll(/^import\s/gm)]).toHaveLength(0);
    expect(code).not.toMatch(/\.includes\s*\(|\.indexOf\s*\(|\.search\s*\(|\.match\s*\(|\.matchAll\s*\(/);
  });
});
