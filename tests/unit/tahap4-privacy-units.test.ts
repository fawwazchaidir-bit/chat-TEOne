/**
 * @tahap-4 Minimisasi data sebelum ke model (butir 9; AGENTS.md §8; D-09 §4). Semua data SINTETIS (domain `.test`, nomor/alamat karangan).
 * Hasil = penyamaran berbasis pola (heuristik): yang diuji adalah pola yang DIJANJIKAN, dan batas yang diakui diuji sebagai batas (bukan disembunyikan).
 */
import { describe, expect, it } from "vitest";
import { DEFAULT_MAX_TURNS, EMPTY_COUNTS, minimizeRequest, PLACEHOLDER, redactText } from "@/modules/ai-agents/privacy";
import type { CompletionRequest } from "@/modules/ai-agents";

const r = (s: string) => redactText(s);

describe("@tahap-4 privasi: nomor telepon", () => {
  it.each([
    ["081234567890", "0812…"], // guard-operational:allow-g3 — nomor karangan uji penyamaran
    ["0812-3456-7890", "tanda hubung"], // guard-operational:allow-g3 — nomor karangan uji penyamaran
    ["0812 3456 7890", "spasi"], // guard-operational:allow-g3 — nomor karangan uji penyamaran
    ["+62 812 3456 7890", "+62 + spasi"], // guard-operational:allow-g3 — nomor karangan uji penyamaran
    ["+6281234567890", "+62 rapat"], // guard-operational:allow-g3 — nomor karangan uji penyamaran
    ["6281234567890", "62 tanpa plus"], // guard-operational:allow-g3 — nomor karangan uji penyamaran
    ["(021) 555-1234", "telepon kantor berkode area"],
    ["021-5551234", "kode area + tanda hubung"],
    ["0812.3456.7890", "titik pemisah"], // guard-operational:allow-g3 — nomor karangan uji penyamaran
  ])("menyamarkan %s (%s)", (num) => {
    const out = r(`Hubungi saya di ${num} ya`);
    expect(out.text).toBe(`Hubungi saya di ${PLACEHOLDER.telepon} ya`);
    expect(out.counts).toEqual({ ...EMPTY_COUNTS, telepon: 1 });
  });
  it("tautan wa.me berisi nomor ikut disamarkan; sisa URL tetap", () => {
    expect(r("klik wa.me/6281234567890?text=halo").text).toBe(`klik wa.me/${PLACEHOLDER.telepon}?text=halo`); // guard-operational:allow-g3 — nomor karangan uji penyamaran
  });
  it("dua nomor dalam satu pesan dihitung dua", () => {
    expect(r("0811-1111-1111 atau 0822 2222 2222").counts.telepon).toBe(2); // guard-operational:allow-g3 — nomor karangan uji penyamaran
  });
});

describe("@tahap-4 privasi: email", () => {
  it("email biasa, bertitik, ber-plus, subdomain", () => {
    const out = r("a.b+c@contoh.test; x_y@mail.contoh.test dan z@contoh.co.id");
    expect(out.text).toBe(`${PLACEHOLDER.email}; ${PLACEHOLDER.email} dan ${PLACEHOLDER.email}`);
    expect(out.counts.email).toBe(3);
  });
  it("email dikaburkan dengan (at)/[at] dan (dot)/[titik]", () => {
    expect(r("ani (at) contoh (dot) test").text).toBe(PLACEHOLDER.email);
    expect(r("budi [at] contoh [titik] test").text).toBe(PLACEHOLDER.email);
  });
  it("digit di nama pengguna email tidak dihitung ganda sebagai nomor", () => {
    const out = r("kirim ke 081234567890123@contoh.test");
    expect(out.counts).toEqual({ ...EMPTY_COUNTS, email: 1 });
  });
});

describe("@tahap-4 privasi: alamat", () => {
  it("alamat berlabel disamarkan sampai akhir baris; baris berikutnya utuh", () => {
    const out = r("Alamat saya: Perumahan Mawar Blok C no 5, Bandung\nTolong kirim brosur");
    expect(out.text).toBe(`${PLACEHOLDER.alamat}\nTolong kirim brosur`);
    expect(out.counts.alamat).toBe(1);
  });
  it("alamat jalan lengkap (Jl., No., RT/RW, Kel., Kec., Kode Pos) dipadatkan menjadi satu penanda", () => {
    const out = r("Kirim ke Jl. Melati Indah No. 12, RT 03/RW 04, Kel. Sukamaju, Kec. Cibeunying, Kota Bandung, Kode Pos 40111 ya");
    expect(out.text).not.toMatch(/Melati|Sukamaju|Cibeunying|40111|RT 03/);
    expect(out.text).toContain(PLACEHOLDER.alamat);
    expect(out.text.endsWith(" ya")).toBe(true);
    expect(out.counts.alamat).toBeGreaterThanOrEqual(1);
  });
  it.each(["Jalan Kenanga 5", "Jl Kenanga 5", "JL. KENANGA 5", "Gg. Mawar 3", "Jalan Raya Bogor Km 30"])("menangkap penanda jalan: %s", (a) => {
    const out = r(`dekat ${a} sebelah toko`);
    expect(out.text).toContain(PLACEHOLDER.alamat);
    expect(out.text).not.toMatch(/Kenanga|Mawar|Bogor/);
  });
  it("kata 'jalan' sehari-hari (huruf kecil) tidak disamarkan", () => {
    const out = r("saya sedang jalan kaki dan jalan-jalan ke kota");
    expect(out.text).toBe("saya sedang jalan kaki dan jalan-jalan ke kota");
  });
  it("nama kota saja (lokasi program) bukan alamat dan dibiarkan", () => {
    expect(r("kelas offline di Kota Bandung atau Jakarta").text).toBe("kelas offline di Kota Bandung atau Jakarta");
  });
});

describe("@tahap-4 privasi: nomor identitas/rekening", () => {
  it("16 digit (bentuk NIK karangan), rekening 10 digit, NPWP berformat → [NOMOR_IDENTITAS]", () => {
    const out = r("NIK 3201234567890001, rekening 1234567890, NPWP 12.345.678.9-012.345");
    expect(out.text).toBe(`NIK ${PLACEHOLDER.identitas}, rekening ${PLACEHOLDER.identitas}, NPWP ${PLACEHOLDER.identitas}`);
    expect(out.counts.identitas).toBe(3);
  });
});

describe("@tahap-4 privasi: yang TIDAK boleh rusak (harga, tanggal, angka pendek)", () => {
  it.each([
    "Harga Rp 1.500.000 per orang",
    "Harga Rp1500000000 untuk kelompok",
    "Harga Rp 1500000000 untuk kelompok",
    "Biaya Rp. 12500000000 total",
    "Anggaran USD 1234567890 per tahun",
    "Biaya IDR 25.000.000",
    "total USD 1.200",
    "1.500.000.000 rupiah",
    "tanggal 15-12-2026 sampai 20-12-2026",
    "2026-12-15 - 2026-12-20",
    "peserta 12 orang, batch 3, kelas 2026",
    "pukul 08.00-17.00 WIB",
    "kode KPK-2026-003",
  ])("dibiarkan: %s", (s) => {
    expect(r(s)).toEqual({ text: s, counts: EMPTY_COUNTS });
  });
});

describe("@tahap-4 privasi: sifat umum", () => {
  const samples = [
    "Halo 0812-3456-7890, email ani@contoh.test, Jl. Melati No. 3, Bandung", // guard-operational:allow-g3 — nomor karangan uji penyamaran
    "Alamat saya: Jl. Kenanga 5\nNIK 3201234567890001",
    "tidak ada data pribadi di sini, Rp 1.500.000",
  ];
  it("idempoten: menyamarkan hasil penyamaran tidak mengubah apa pun", () => {
    for (const s of samples) { const once = r(s).text; expect(r(once)).toEqual({ text: once, counts: EMPTY_COUNTS }); }
  });
  it("teks kosong dan teks tanpa data pribadi tidak berubah", () => {
    expect(r("")).toEqual({ text: "", counts: EMPTY_COUNTS });
    expect(r("Apakah kelas ini ada sertifikat BNSP?").text).toBe("Apakah kelas ini ada sertifikat BNSP?");
  });
  it("tidak ada data asli yang bocor lewat hasil: setelah disamarkan, pola yang sama tidak ditemukan lagi", () => {
    for (const s of samples) {
      const out = r(s).text;
      expect(out).not.toMatch(/\d{9,}|@contoh\.test|Melati|Kenanga/);
    }
  });
  it("batas yang diakui: nama orang dan angka yang dieja TIDAK disamarkan (heuristik, bukan jaminan)", () => {
    expect(r("nama saya Budi Santoso, nol delapan satu dua tiga empat lima enam tujuh").text).toBe("nama saya Budi Santoso, nol delapan satu dua tiga empat lima enam tujuh");
  });
});

const baseReq = (messages: CompletionRequest["messages"]): CompletionRequest => ({ model: "anthropic/claude-haiku-5-5", maxTokens: 32, messages });

describe("@tahap-4 privasi: minimizeRequest (batas giliran + penyamaran pada peran non-sistem)", () => {
  it("peran system utuh (tidak disamarkan); user dan assistant disamarkan", () => {
    const { request, report } = minimizeRequest(baseReq([
      { role: "system", content: "Admisi: hubungi 0811-0000-0000 atau admisi@contoh.test" }, // guard-operational:allow-g3 — nomor karangan uji penyamaran
      { role: "user", content: "no saya 0812-3456-7890" }, // guard-operational:allow-g3 — nomor karangan uji penyamaran
      { role: "assistant", content: "baik, kami catat ani@contoh.test" },
    ]));
    expect(request.messages[0]!.content).toBe("Admisi: hubungi 0811-0000-0000 atau admisi@contoh.test"); // guard-operational:allow-g3 — nomor karangan uji penyamaran
    expect(request.messages[1]!.content).toBe(`no saya ${PLACEHOLDER.telepon}`);
    expect(request.messages[2]!.content).toBe(`baik, kami catat ${PLACEHOLDER.email}`);
    expect(report).toEqual({ telepon: 1, email: 1, alamat: 0, identitas: 0, turnDipangkas: 0 });
  });
  it("hanya N pesan non-sistem TERAKHIR yang dikirim; urutan dan pesan system dipertahankan; jumlah yang dipangkas dilaporkan", () => {
    const msgs: CompletionRequest["messages"] = [{ role: "system", content: "S" }];
    for (let i = 1; i <= 15; i++) msgs.push({ role: i % 2 ? "user" : "assistant", content: `pesan ${i}` });
    const { request, report } = minimizeRequest(baseReq(msgs), { maxTurns: 4 });
    expect(request.messages.map((m) => m.content)).toEqual(["S", "pesan 12", "pesan 13", "pesan 14", "pesan 15"]);
    expect(report.turnDipangkas).toBe(11);
  });
  it("bawaan N = 10; data pribadi pada pesan yang DIPANGKAS tidak ikut dihitung (tidak dikirim sama sekali)", () => {
    expect(DEFAULT_MAX_TURNS).toBe(10);
    const msgs: CompletionRequest["messages"] = [{ role: "user", content: "no lama 0811-1111-1111" }]; // guard-operational:allow-g3 — nomor karangan uji penyamaran
    for (let i = 0; i < 10; i++) msgs.push({ role: "user", content: `isi ${i}` });
    const { request, report } = minimizeRequest(baseReq(msgs));
    expect(request.messages).toHaveLength(10);
    expect(JSON.stringify(request)).not.toContain("0811");
    expect(report).toMatchObject({ telepon: 0, turnDipangkas: 1 });
  });
  it("tidak mengubah masukan (objek asli utuh) dan N tidak sah dipaksa ≥ 1", () => {
    const input = baseReq([{ role: "user", content: "0812-3456-7890" }, { role: "user", content: "halo" }]); // guard-operational:allow-g3 — nomor karangan uji penyamaran
    const snap = JSON.stringify(input);
    const out = minimizeRequest(input, { maxTurns: 0 });
    expect(JSON.stringify(input)).toBe(snap);
    expect(out.request.messages).toEqual([{ role: "user", content: "halo" }]);
  });
  it("parameter lain (model, maxTokens, temperature) dibawa apa adanya", () => {
    const { request } = minimizeRequest({ model: "x/y", maxTokens: 7, temperature: 0.3, messages: [{ role: "user", content: "a" }] });
    expect(request).toMatchObject({ model: "x/y", maxTokens: 7, temperature: 0.3 });
  });
});
