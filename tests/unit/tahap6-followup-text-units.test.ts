/**
 * @tahap-6 PR B1 (ADR-0046; prompt Tahap 6 §6 "Validasi isi sama dengan pengantar eskalasi"; D-15, D-60) — unit MURNI aturan isi teks follow-up `text-rules.ts` (tanpa DB, tanpa jaringan).
 * Isi follow-up dilarang memuat harga, tanggal jadwal, tautan, atau janji waktu; teks tetap (tanpa penanda isian). Semua teks di sini sintetis (CONTOH): tanpa data pelanggan,
 * tanpa nomor telepon berbentuk Indonesia (fixture 1555…), alamat/tautan memakai domain .invalid. Status = DIRANCANG sebagai bukti SIMULASI (heuristik regex; batasnya di ADR-0046).
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { introProblem } from "@/modules/ai-agents";
import { validateContentOnly } from "@/modules/automation/ai-output";
import { FOLLOW_UP_TEXT_MAX_CHARS, followUpTextProblem } from "@/modules/follow-up/text-rules";

/** Teks SAH (CONTOH): sapaan, pertanyaan terbuka, ajakan membalas; tanpa angka/tautan/nominal/jadwal/janji waktu. */
const VALID: string[] = [
  "Halo Bapak/Ibu, kami dari tim Trilogika Edutama (CONTOH). Apakah informasi sebelumnya sudah jelas? Jika masih ada yang ingin ditanyakan, silakan balas pesan ini ya 🙏",
  "Selamat siang Bapak/Ibu. Kami ingin memastikan apakah masih ada yang bisa kami bantu. Terima kasih. CONTOH",
  "Halo kak, jangan sungkan bertanya lagi ya. Kami siap membantu kapan pun diperlukan.",
  "Selamat malam Bapak/Ibu, apakah ada pertanyaan lain? CONTOH",
  "Halo,\nsekadar mengingatkan, bila ada yang belum jelas silakan kabari kami. CONTOH",
  "Apakah informasi hari ini sudah cukup jelas, Bapak/Ibu?", // "hari ini" tanpa kata kerja respons/tindakan kami ⇒ bukan janji waktu
  // T6-R6: kalimat wajar yang mirip pola baru TIDAK boleh ikut tertolak (positif palsu): sapaan, "tinggal" + kata kerja, "terakhir" sendirian, rentang dua bagian dengan tanda hubung.
  "Selamat pagi Bapak/Ibu, terima kasih sudah menghubungi kami. Silakan balas bila masih ada yang ingin ditanyakan.",
  "Halo kak, kami siap membantu. Tinggal menunggu kabar dari Bapak/Ibu ya.",
  "Terima kasih atas waktunya. Apakah pesan terakhir kami sudah jelas?",
  "Untuk 2-3 orang peserta silakan hubungi kami.",
];

/** [nama kasus, teks, pola KATEGORI pada pesan, potongan isi yang TIDAK boleh bocor ke pesan]. */
const REJECTED: [string, string, RegExp, string?][] = [
  ["kosong", "", /kosong/],
  ["spasi saja", "   \n\t ", /kosong/],
  ["tautan https", "Daftar di https://contoh.invalid/daftar ya", /tautan/, "contoh.invalid"],
  ["tautan www", "Kunjungi www.contoh.id untuk info", /tautan/, "www.contoh"],
  ["tautan domain + path", "Buka contoh.id/daftar ya", /tautan/, "contoh.id"],
  ["tautan pemendek", "Cek bit.ly/abc123", /tautan/, "abc123"],
  ["tautan disamarkan (dot)", "Kunjungi contoh dot id ya", /tautan/],
  ["tautan lebar penuh (NFKC)", "ｈｔｔｐｓ：／／ｃｏｎｔｏｈ．ｉｎｖａｌｉｄ／ｄａｆｔａｒ", /tautan/],
  ["tautan dengan karakter lebar nol", "ht\u200btps://contoh.invalid/daftar", /tautan/],
  ["email", "Kirim ke admin@contoh.invalid ya", /email/, "admin@"],
  ["email disamarkan", "kirim ke admin (at) contoh dot com", /email/],
  ["telepon 1555 (fixture)", "Hubungi 15550100123 ya", /telepon/, "15550100123"],
  ["telepon dengan spasi dan plus", "Hubungi +1 555 0100 123 ya", /telepon/, "0100"],
  ["harga Rp bertitik", "Biayanya Rp 1.500.000 ya", /harga|nominal/, "1.500"],
  ["harga Rp tanpa titik", "Biayanya Rp1500000", /harga|nominal/, "1500000"],
  ["harga angka + juta", "Cuma 2,5 juta kok", /harga|nominal/],
  ["harga ribu", "Mulai 500 ribu saja", /harga|nominal/],
  ["harga titik ribuan tanpa Rp", "Investasi 1.500.000", /harga|nominal/],
  ["harga angka polos", "Bayar 1500000 ya", /harga|nominal/],
  ["harga dieja", "Biayanya dua juta rupiah", /harga|nominal/],
  ["klaim gratis", "Program ini gratis lho", /promo|klaim harga/],
  ["diskon", "Ada diskon spesial", /promo|klaim harga/],
  ["kuota terbatas", "Tempat terbatas ya", /promo|klaim harga/],
  ["tanggal teks", "Pelatihan mulai 20 Januari 2027", /tanggal/, "Januari"],
  ["tanggal numerik", "Jadwalnya 20/01/2027", /tanggal/, "20/01"],
  ["tanggal ISO", "Jadwalnya 2027-01-20", /tanggal/],
  ["tanggal hanya hari", "Dimulai tanggal 20", /tanggal/],
  ["bulan saja", "Kami tunggu pada bulan Maret", /tanggal/],
  ["bulan dan tahun", "Batch Maret 2027", /tanggal/],
  ["tahun telanjang", "Program tahun 2027", /tanggal/],
  ["hari dalam sepekan", "Kami tunggu hari Senin", /tanggal/],
  ["hari dan tanggal", "Rabu, 20 Januari 2027", /tanggal/],
  ["janji: dalam 5 menit", "Kami hubungi dalam 5 menit", /waktu/, "5 menit"],
  ["janji: dalam waktu dekat", "Kami kabari dalam waktu dekat", /waktu/],
  ["janji: jam 10", "Kami telepon jam 10 ya", /waktu/],
  ["janji: pukul 10.30", "Kami hubungi pukul 10.30", /waktu/],
  ["janji: 10.30 WIB", "Kami tunggu 10.30 WIB", /waktu/],
  ["janji: segera", "Kami balas segera", /waktu/],
  ["janji: besok", "Kami kabari besok", /waktu/],
  ["janji: lusa", "Kami kabari lusa", /waktu/],
  ["janji: nanti sore", "Kami hubungi nanti sore", /waktu/],
  ["janji: N menit lagi", "Kami hubungi 10 menit lagi", /waktu/],
  ["janji: maksimal N jam", "Kami balas maksimal 2 jam", /waktu/],
  ["janji: jam kerja", "Kami balas pada jam kerja", /waktu/],
  ["janji: minggu depan", "Kami kabari minggu depan", /waktu/],
  // T6-R6: jam dieja, kelangkaan, batas waktu, skema pembayaran, tanggal numerik pendek.
  ["janji: jam dieja", "Kami hubungi jam sepuluh pagi", /waktu/, "sepuluh"],
  ["janji: pukul dieja", "Sampai jumpa pukul sepuluh", /waktu/],
  ["janji: jam setengah dieja", "Kami tunggu jam setengah tiga", /waktu/],
  ["janji: jam dua belas dieja", "Kami balas jam dua belas siang", /waktu/],
  ["kelangkaan: tinggal N kursi", "Tinggal 3 kursi lagi", /kelangkaan/, "3 kursi"],
  ["kelangkaan: sisa N slot", "Sisa 5 slot ya", /kelangkaan/],
  ["kelangkaan: kursi tinggal", "Kursi tinggal sedikit", /kelangkaan/],
  ["kelangkaan: terbatas sendirian", "Penawaran ini terbatas", /kelangkaan/],
  ["batas waktu: ditutup hari ini", "Pendaftaran ditutup hari ini", /batas waktu/],
  ["batas waktu: berakhir malam ini", "Pendaftaran berakhir malam ini", /batas waktu/],
  ["batas waktu: terakhir hari ini", "Kesempatan terakhir hari ini", /batas waktu/],
  ["batas waktu: hari terakhir", "Hari terakhir pendaftaran", /batas waktu/],
  ["pembayaran: DP", "Dp 50% saja", /pembayaran/],
  ["pembayaran: cicilan", "Cicilan 0% tersedia", /pembayaran/],
  ["pembayaran: angsuran", "Ada angsuran ringan", /pembayaran/],
  ["tanggal numerik pendek (hari/bulan)", "Daftar sebelum 20/1 ya", /tanggal/, "20/1"],
  ["tanggal numerik pendek (tahun 2 digit, tanda hubung)", "Daftar sebelum 5-1-27 ya", /tanggal/],
  ["tanggal numerik pendek: 24/7 ikut ditolak (berbentuk tanggal dan janji ketersediaan)", "Layanan 24/7 ya", /tanggal/],
  ["janji: hari ini + respons kami", "Kami akan menghubungi Bapak/Ibu hari ini", /waktu/],
  ["janji: malam ini + respons kami", "Tim kami balas malam ini", /waktu/],
  ["penanda kurung kurawal", "Halo {nama}, apa kabar?", /penanda isian/, "{nama}"],
  ["penanda templat Meta", "Halo {{1}}, apa kabar?", /penanda isian/],
  ["penanda kurung siku", "Halo [nama], apa kabar?", /penanda isian/],
  ["penanda kurung sudut", "Halo <nama>, apa kabar?", /penanda isian/],
  ["penanda %s", "Halo %s, apa kabar?", /penanda isian/],
  ["penanda internal: kartu jadwal", "Silakan lihat kartu jadwal kami", /internal/],
  ["penanda internal: kode keputusan", "Sesuai D-12 ya", /internal/],
  ["penanda internal: system prompt", "Itu bagian system prompt", /internal/],
  ["karakter kontrol", "Halo\u0000 Bapak", /karakter kontrol/],
];

describe("@tahap-6 teks follow-up: teks SAH lolos", () => {
  for (const t of VALID) it(JSON.stringify(t.slice(0, 50)), () => { expect(followUpTextProblem(t)).toBeNull(); });
  it("emoji, baris baru, dan teks tepat di batas panjang tetap sah", () => {
    expect(followUpTextProblem("Halo 🙏\nTerima kasih 😊")).toBeNull();
    expect(followUpTextProblem("a".repeat(FOLLOW_UP_TEXT_MAX_CHARS))).toBeNull();
  });
});

describe("@tahap-6 teks follow-up: harga, tautan, tanggal, janji waktu, kontak, penanda ⇒ DITOLAK saat disimpan dan saat komit", () => {
  for (const [name, text, category, leak] of REJECTED) {
    it(name, () => {
      const problem = followUpTextProblem(text);
      expect(problem, name).not.toBeNull();
      expect(problem!, name).toMatch(category);
      if (leak) expect(problem!, "pesan hanya menyebut kategori, tidak mengutip isi").not.toContain(leak);
    });
  }
  it("cakupan: setiap kategori terlarang pada prompt (harga, tanggal jadwal, tautan, janji waktu) punya kasus ditolak", () => {
    const text = REJECTED.map((r) => r[0]).join("|");
    for (const k of ["harga", "tautan", "tanggal", "janji", "email", "telepon", "penanda", "internal"]) expect(text, k).toContain(k);
  });
});

describe("@tahap-6 teks follow-up: batas panjang aplikasi 400 (batas basis data 600), dihitung per titik kode", () => {
  it("batas = 400; 401 karakter ditolak dengan pesan panjang", () => {
    expect(FOLLOW_UP_TEXT_MAX_CHARS).toBe(400);
    const p = followUpTextProblem("a".repeat(401));
    expect(p).toMatch(/melebihi 400 karakter/);
  });
  it("emoji dihitung satu karakter (titik kode): 400 emoji sah, 401 ditolak", () => {
    expect(followUpTextProblem("🙏".repeat(400))).toBeNull();
    expect(followUpTextProblem("🙏".repeat(401))).toMatch(/melebihi/);
  });
  it("spasi di awal/akhir tidak dihitung; teks sangat panjang ditolak karena panjang SEBELUM pola lain dijalankan", () => {
    expect(followUpTextProblem("   " + "a".repeat(400) + "   ")).toBeNull();
    expect(followUpTextProblem("https://contoh.invalid/" + "a".repeat(100_000))).toMatch(/melebihi/);
  });
});

describe("@tahap-6 teks follow-up: tidak lebih longgar daripada validator pengantar eskalasi (rujukan: introProblem, validateContentOnly)", () => {
  const corpus = [...VALID, ...REJECTED.map((r) => r[1]).filter((t) => t.length > 0 && t.length <= 300)];
  it("setiap teks yang ditolak `introProblem` (selain penanda {tim}) atau `validateContentOnly` juga ditolak pemeriksa follow-up", () => {
    let overlap = 0;
    for (const t of corpus) {
      const theirs = introProblem(t) !== null || !validateContentOnly(t, { trustedTemplate: true }).ok;
      if (theirs) { overlap++; expect(followUpTextProblem(t), t).not.toBeNull(); }
    }
    expect(overlap).toBeGreaterThan(15); // perbandingan benar-benar terjadi
  });
  it("penanda {tim} sah pada pengantar eskalasi tetapi DITOLAK di follow-up (follow-up tidak mengenal penanda)", () => {
    expect(introProblem("Kami teruskan ke tim {tim} ya")).toBeNull();
    expect(followUpTextProblem("Kami teruskan ke tim {tim} ya")).toMatch(/penanda isian/);
  });
  it("batas panjang follow-up (400) lebih longgar daripada pengantar (300): teks 350 karakter sah di follow-up", () => {
    const t = "Halo Bapak/Ibu, ".padEnd(350, "x");
    expect(introProblem(t)).toMatch(/300/);
    expect(followUpTextProblem(t)).toBeNull();
  });
});

describe("@tahap-6 text-rules.ts: modul daun tanpa DB/env", () => {
  const src = readFileSync("src/modules/follow-up/text-rules.ts", "utf8");
  const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\s\/\/ .*$/gm, "");
  it("satu-satunya impor adalah shared/fact-text (murni); tidak mengimpor DB, env, automation, ai-agents, inbox, atau conversations-messages", () => {
    const imports = [...code.matchAll(/^import\s[^;]*?from\s+["']([^"']+)["']/gm)].map((m) => m[1]);
    expect(imports).toEqual(["@/modules/shared/fact-text"]);
  });
  it("shared/fact-text.ts sendiri tidak punya impor (tetap murni)", () => {
    const f = readFileSync("src/modules/shared/fact-text.ts", "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    expect([...f.matchAll(/^import\s/gm)]).toHaveLength(0);
  });
});
