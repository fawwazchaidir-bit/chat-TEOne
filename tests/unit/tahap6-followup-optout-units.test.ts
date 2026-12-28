/**
 * @tahap-6 PR B1 (ADR-0046; D-61) — unit MURNI deteksi opt-out pelanggan `optout.ts` (tanpa DB, tanpa jaringan). Pencocokan sengaja SEMPIT: seluruh pesan = satu frasa dari daftar
 * (boleh diapit paling banyak 3 KATA pengisi sopan santun; "terima kasih" dihitung dua kata), BUKAN pencarian kata di dalam kalimat. Banyak tes NEGATIF karena kesalahan yang mahal adalah menuduh pelanggan berhenti
 * padahal tidak (opt-out mematikan follow-up permanen sampai admin mencabutnya). Status = DIRANCANG sebagai bukti SIMULASI (fungsi murni); semua kalimat pelanggan di sini sintetis.
 * P108-3 (audit PR #108): daftar bawaan diperluas dari 3 ke 11 frasa (D-61 + D-66: delapan frasa baru = keputusan pemilik 27 Des 2026); bagian "P108-3" di bawah memuat positif (delapan contoh audit
 * persis + variasi), NEGATIF wajib, dan daftar contoh yang TETAP tidak terdeteksi (batas jujur ADR-0047 §3). Pencocok tidak diubah.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "@/modules/follow-up/constants";
import { detectOptOutPhrase, normalizeForOptOut } from "@/modules/follow-up/optout";

const PHRASES = DEFAULT_SETTINGS.optOutPhrases; // 11 frasa (P108-3): tiga frasa awal D-61 + delapan frasa keputusan pemilik D-66

/** Daftar bawaan persis (isi DAN urutan): tiga frasa awal D-61, lalu delapan frasa P108-3. Satu-satunya pin literal; tes lain memakai `PHRASES` / `DEFAULT_SETTINGS` secara simbolis. */
const BAWAAN_11 = [
  "stop", "berhenti", "jangan kirim lagi",
  "stop kirim pesan", "jangan hubungi saya lagi", "jangan chat saya lagi", "berhenti menghubungi saya", "jgn kirim lagi", "unsubscribe", "stop promosi", "berhenti kirim wa",
];

describe("@tahap-6 opt-out: daftar kata bawaan sempit (D-61)", () => {
  // DIUBAH (P108-3): asersi lama `toEqual(["stop", "berhenti", "jangan kirim lagi"])` (tiga frasa) menjadi 11 frasa karena daftar bawaan memang diperluas atas perintah pemilik.
  it("bawaan = 11 frasa: stop, berhenti, jangan kirim lagi (D-61) + delapan frasa P108-3 (keputusan pemilik D-66)", () => {
    expect([...PHRASES]).toEqual(BAWAAN_11);
    expect(PHRASES).toHaveLength(11);
    expect([...PHRASES].slice(0, 3), "tiga frasa awal D-61 tetap di depan dengan urutan lama").toEqual(["stop", "berhenti", "jangan kirim lagi"]);
  });

  it("tiap frasa bawaan sudah ternormalisasi, unik, 2–40 karakter, dan SENDIRIAN terdeteksi sebagai dirinya sendiri (urutan daftar tidak membuat frasa lebih awal merebutnya)", () => {
    expect(new Set(PHRASES.map(normalizeForOptOut)).size, "tidak ada frasa kembar setelah normalisasi").toBe(PHRASES.length);
    for (const p of PHRASES) {
      expect(normalizeForOptOut(p), `${p}: bentuk tersimpan = bentuk ternormalisasi`).toBe(p);
      expect(p.length, `${p}: panjang`).toBeGreaterThanOrEqual(2);
      expect(p.length, `${p}: panjang`).toBeLessThanOrEqual(40);
      expect(detectOptOutPhrase(p, PHRASES), `${p}: frasa yang ditulis persis harus mengembalikan dirinya`).toBe(p);
    }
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

/*
 * P108-3 (audit PR #108): permintaan berhenti yang lazim tidak dikenali, dibalas AI, lalu FU-1 tetap terkirim. Delapan frasa ditambahkan ke daftar bawaan (keputusan pemilik D-66, 27 Des 2026). Pencocok TIDAK dilonggarkan, jadi bagian NEGATIF di bawah (D-61: kesalahan paling mahal = menuduh pelanggan berhenti) sama pentingnya dengan bagian positif.
 * Status = bukti SIMULASI (fungsi murni; semua kalimat sintetis). Perilaku pelanggan nyata dan Meta nyata BELUM diuji.
 */
describe("@tahap-6 opt-out P108-3: delapan frasa bawaan baru — kasus POSITIF", () => {
  /** Contoh audit PERSIS (huruf besar/kecil sebagaimana ditulis auditor) dan frasa daftar yang harus dikembalikan. */
  const AUDIT: [string, string][] = [
    ["stop kirim pesan", "stop kirim pesan"],
    ["jangan hubungi saya lagi", "jangan hubungi saya lagi"],
    ["Jangan chat saya lagi ya", "jangan chat saya lagi"], // frasa + pengisi "ya"
    ["tolong berhenti menghubungi saya", "berhenti menghubungi saya"], // pengisi "tolong" + frasa
    ["jgn kirim lagi", "jgn kirim lagi"],
    ["unsubscribe", "unsubscribe"],
    ["STOP promosi", "stop promosi"],
    ["berhenti kirim wa", "berhenti kirim wa"],
  ];
  for (const [text, phrase] of AUDIT) {
    it(`contoh audit ${JSON.stringify(text)} ⇒ ${JSON.stringify(phrase)}`, () => { expect(detectOptOutPhrase(text, PHRASES)).toBe(phrase); });
  }

  it("kedelapan contoh audit terdeteksi dan tiap frasa baru terwakili tepat satu kali (tidak ada frasa baru yang tidak diuji)", () => {
    expect(AUDIT).toHaveLength(8);
    expect(new Set(AUDIT.map(([, p]) => p))).toEqual(new Set(BAWAAN_11.slice(3)));
  });

  // Variasi wajar: huruf besar, tanda baca, emoji, pengisi ("ya", "kak", "dong", "tolong", "mohon") hingga 3 kata.
  const VARIAN: [string, string][] = [
    ["Stop kirim pesan!!", "stop kirim pesan"], ["STOP KIRIM PESAN 🙏", "stop kirim pesan"], ["stop kirim pesan ya kak", "stop kirim pesan"], ["tolong stop kirim pesan dong", "stop kirim pesan"],
    ["Jangan hubungi saya lagi.", "jangan hubungi saya lagi"], ["jangan hubungi saya lagi dong kak", "jangan hubungi saya lagi"], ["mohon jangan hubungi saya lagi ya", "jangan hubungi saya lagi"],
    ["jangan chat saya lagi", "jangan chat saya lagi"], ["JANGAN CHAT SAYA LAGI!!!", "jangan chat saya lagi"], ["Jangan chat saya lagi ya kak 🙏", "jangan chat saya lagi"],
    ["berhenti menghubungi saya", "berhenti menghubungi saya"], ["Tolong berhenti menghubungi saya ya kak", "berhenti menghubungi saya"], ["berhenti menghubungi saya dong", "berhenti menghubungi saya"],
    ["Jgn kirim lagi ya", "jgn kirim lagi"], ["JGN KIRIM LAGI!!!", "jgn kirim lagi"], ["jgn, kirim lagi", "jgn kirim lagi"], ["tolong jgn kirim lagi dong", "jgn kirim lagi"],
    ["Unsubscribe.", "unsubscribe"], ["UNSUBSCRIBE 🙏", "unsubscribe"], ["unsubscribe dong kak", "unsubscribe"], ["tolong unsubscribe ya", "unsubscribe"], ["ＵＮＳＵＢＳＣＲＩＢＥ", "unsubscribe"],
    ["stop promosi ya kak", "stop promosi"], ["tolong stop promosi", "stop promosi"], ["Stop, promosi!", "stop promosi"], ["stop promosi terima kasih", "stop promosi"],
    ["Berhenti kirim WA ya", "berhenti kirim wa"], ["mohon berhenti kirim WA dong", "berhenti kirim wa"], ["berhenti kirim wa 🙏", "berhenti kirim wa"], ["BERHENTI KIRIM WA", "berhenti kirim wa"],
  ];
  for (const [text, phrase] of VARIAN) {
    it(`variasi ${JSON.stringify(text)} ⇒ ${JSON.stringify(phrase)}`, () => { expect(detectOptOutPhrase(text, PHRASES)).toBe(phrase); });
  }

  it("frasa baru tidak merebut frasa lama: \"stop\", \"berhenti\", \"jangan kirim lagi\" tetap dikembalikan sebagai frasa lama (urutan daftar: yang pertama cocok)", () => {
    expect(detectOptOutPhrase("stop", PHRASES)).toBe("stop");
    expect(detectOptOutPhrase("berhenti ya", PHRASES)).toBe("berhenti");
    expect(detectOptOutPhrase("Jangan kirim lagi ya kak", PHRASES)).toBe("jangan kirim lagi");
  });
});

describe("@tahap-6 opt-out P108-3: delapan frasa bawaan baru — kasus NEGATIF WAJIB (bukan permintaan berhenti; tidak boleh mematikan follow-up)", () => {
  const NEGATIF = [
    "tolong jangan berhenti menghubungi saya", // makna KEBALIKAN: "jangan berhenti" ≠ "berhenti"
    "Kenapa saya harus stop kirim pesan?", "bus stop kirim pesan", "Jangan berhenti kirim info promosi ya", "Cara unsubscribe newsletter gimana?", "Stop promosinya mahal", "Mau stop kirim pesan?",
    "jangan hubungi saya lagi besok, saya sibuk", "berhenti kirim wa ke nomor kantor saja", "stop kirim pesan promosi ke nomor lama saja",
    // bagian frasa saja, atau frasa diikuti kata yang BUKAN pengisi
    "jangan hubungi saya", "berhenti menghubungi", "stop kirim", "kirim pesan", "promosi", "stop kirim pesan itu", "jangan chat saya lagi besok", "unsubscribe tidak bisa", "bagaimana cara unsubscribe",
    "kapan bisa berhenti menghubungi saya", "saya mau stop kirim pesan promosi saja", "jgn kirim lagi dulu nanti kabari saya",
  ];
  it("jumlah kasus negatif ≥ 12", () => { expect(NEGATIF.length).toBeGreaterThanOrEqual(12); });
  for (const text of NEGATIF) {
    it(JSON.stringify(text), () => { expect(detectOptOutPhrase(text, PHRASES)).toBeNull(); });
  }

  it("pesan sangat panjang (> 500 karakter) tidak pernah cocok walau diawali frasa baru; spasi berlebih di bawah batas tetap cocok", () => {
    const panjang = `stop kirim pesan ${"lagi ".repeat(120)}`;
    expect(panjang.length).toBeGreaterThan(500);
    expect(detectOptOutPhrase(panjang, PHRASES)).toBeNull();
    expect(detectOptOutPhrase(`unsubscribe ${"x".repeat(600)}`, PHRASES)).toBeNull();
    expect(detectOptOutPhrase(`jangan chat saya lagi${" ".repeat(100)}`, PHRASES)).toBe("jangan chat saya lagi");
  });

  it("batas pengisi tidak dilonggarkan untuk frasa baru: tepat 3 kata pengisi masih cocok, 4 kata pengisi TIDAK", () => {
    expect(detectOptOutPhrase("tolong mohon stop kirim pesan ya", PHRASES)).toBe("stop kirim pesan"); // tolong + mohon + ya = 3
    expect(detectOptOutPhrase("tolong mohon stop kirim pesan ya kak", PHRASES)).toBeNull(); // 4
    expect(detectOptOutPhrase("tolong mohon unsubscribe ya", PHRASES)).toBe("unsubscribe"); // 3
    expect(detectOptOutPhrase("tolong mohon unsubscribe ya kak", PHRASES)).toBeNull(); // 4
  });
});

describe("@tahap-6 opt-out P108-3: BATAS JUJUR — contoh yang TETAP tidak terdeteksi (harus sama dengan daftar di ADR-0047 §3 dan panduan operator)", () => {
  // Pelanggan seperti ini dibalas AI dan dapat menerima FU-1 DAN FU-2, berulang pada setiap balasan AI berikutnya, sampai admin menandai opt-out manual atau frasanya ditambahkan.
  const TETAP_TIDAK_TERDETEKSI = [
    "stop kok", "stop banget", "stop bro", // pengisi di luar daftar tertutup
    "mohon berhenti mengirim", "tolong jangan kirim pesan lagi", "berhenti kirim pesan", "tolong berhenti kirim pesan", // kata kerja/objek di luar daftar bawaan
    "setop", "stooop", "stop stop", // ejaan variasi, pemanjangan, pengulangan
    "saya sudah tidak ingin dihubungi lagi ya", "tolong mohon stop ya kak", // berbelit; pengisi lebih dari 3 kata
    "please stop sending messages", "please do not message me again", // bahasa asing
  ];
  for (const text of TETAP_TIDAK_TERDETEKSI) {
    it(JSON.stringify(text), () => { expect(detectOptOutPhrase(text, PHRASES)).toBeNull(); });
  }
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
