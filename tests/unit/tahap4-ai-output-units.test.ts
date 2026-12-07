/**
 * @tahap-4 Keluaran model untuk pipeline jawab (butir 10, ADR-0022): pembacaan keputusan terstruktur, validasi aplikasi (pemeriksaan #9), kueri knowledge, perakit instruksi sistem.
 * Murni (tanpa DB/jaringan). Penjaga keluaran lengkap (pencocokan harga/tautan persis, brief, flyer) = butir 11 — di sini garis dasar DENY-BY-DEFAULT.
 */
import { describe, expect, it } from "vitest";
import { defaultConfig, type AgentConfigV1 } from "@/modules/ai-agents";
import { knowledgeQuery, buildSystemPrompt, type AgentRuntime } from "@/modules/automation/ai-context";
import { MAX_ANSWER_CHARS, parseModelOutput, validateAnswerText } from "@/modules/automation/ai-output";

const cfg = (o: Partial<AgentConfigV1> = {}): AgentConfigV1 => ({ ...defaultConfig(), emoji: { mode: "terbatas", diizinkan: ["😊", "🙏"] }, ...o });
const v = (t: string, c: AgentConfigV1 = cfg()) => validateAnswerText(t, c);

describe("@tahap-4 ai-output: pembacaan keputusan model", () => {
  it("jawab: objek JSON sah (juga dalam pagar kode dan dengan teks pembuka) dibaca; nilai kosong → null", () => {
    expect(parseModelOutput('{"keputusan":"jawab","teks":" Halo ","program":"KPK","kode_batch":"B-1","sertakan_tautan":true}')).toEqual({ kind: "jawab", teks: "Halo", program: "KPK", kodeBatch: "B-1", sertakanTautan: true, kirimBrief: false, sertakanAlamat: false, skema: null });
    // ADR-0030: bidang baru sertakan_alamat dibaca hanya bila persis true
    expect(parseModelOutput('{"keputusan":"jawab","teks":"Halo","sertakan_alamat":true}')).toMatchObject({ kind: "jawab", sertakanAlamat: true });
    expect(parseModelOutput('{"keputusan":"jawab","teks":"Halo","sertakan_alamat":"true"}').kind).toBe("tidak_valid");
    expect(parseModelOutput('```json\n{"keputusan":"jawab","teks":"Halo","program":null}\n```')).toMatchObject({ kind: "jawab", program: null, kodeBatch: null, sertakanTautan: false });
    expect(parseModelOutput('Berikut jawabannya: {"keputusan":"jawab","teks":"Hai"} selesai')).toMatchObject({ kind: "jawab", teks: "Hai" });
  });
  it("eskalasi: alasan dikenal dipertahankan; tidak dikenal → 'tidak_dikenal'; ringkasan dipotong aman", () => {
    expect(parseModelOutput('{"keputusan":"eskalasi","alasan":"minta_manusia","ringkasan":"ingin bicara"}')).toMatchObject({ kind: "eskalasi", alasan: "minta_manusia", ringkasan: "ingin bicara" });
    expect(parseModelOutput('{"keputusan":"eskalasi","alasan":"ngawur"}')).toMatchObject({ kind: "eskalasi", alasan: "tidak_dikenal", ringkasan: "" });
  });
  it("apa pun yang tidak sah → tidak_valid (tidak dikirim): bukan JSON, JSON rusak, skema salah, teks kosong, keputusan tak dikenal, teks terlalu panjang", () => {
    for (const [raw, d] of [["halo saja", "bukan_json"], ["{ rusak }", "json_rusak"], ['{"keputusan":"jawab"}', "skema_tidak_sesuai"], ['{"keputusan":"jawab","teks":""}', "skema_tidak_sesuai"],
      ['{"keputusan":"hapus_semua"}', "skema_tidak_sesuai"], [`{"keputusan":"jawab","teks":"${"x".repeat(4001)}"}`, "skema_tidak_sesuai"], ["", "bukan_json"]] as const) {
      expect(parseModelOutput(raw), raw.slice(0, 30)).toEqual({ kind: "tidak_valid", detail: d });
    }
  });
  it("keluaran sangat panjang diproses cepat (< 100 ms) tanpa melempar", () => {
    const t = performance.now();
    parseModelOutput("{".repeat(500_000));
    parseModelOutput(`{"keputusan":"jawab","teks":"${"a".repeat(400_000)}"}`);
    expect(performance.now() - t).toBeLessThan(100);
  });
});

describe("@tahap-4 ai-output: validasi jawaban (pemeriksaan #9), garis dasar deny-by-default", () => {
  it("jawaban sah (2 kalimat ≤ 15 kata, 1 pertanyaan, emoji diizinkan) lolos", () => {
    expect(v("Halo Bapak/Ibu 😊 Pelatihan ini berlangsung online. Boleh saya tahu nama Anda?")).toEqual({ ok: true });
  });
  it.each([
    ["", "kosong"],
    ["x".repeat(MAX_ANSWER_CHARS + 1), "terlalu_panjang"],
    ["Daftar di https://contoh.id/daftar ya.", "url_dari_model"],
    ["Kunjungi www.contoh.com sekarang.", "url_dari_model"],
    ["Buka contoh.co.id saja.", "url_dari_model"],
    ["Biayanya Rp 2.500.000.", "nominal_dari_model"],
    ["Biayanya 2 juta rupiah.", "nominal_dari_model"],
    ["Biayanya 2.500.000 saja.", "nominal_dari_model"],
    ["Status WAITLIST.", "teks_internal"],
    ["Ini D-15 ya.", "teks_internal"],
    ["Kami hubungi dalam 2 jam.", "janji_waktu"],
    ["Dibalas pada jam kerja.", "janji_waktu"],
    ["Hubungi 0811-2222-3333 ya.", "data_pribadi"], // guard-operational:allow-g3 — nomor karangan uji validasi
    ["Email ke ani@contoh.test ya.", "data_pribadi"],
    ["Satu. Dua. Tiga.", "terlalu_banyak_kalimat"],
    [`${"kata ".repeat(16).trim()}.`, "kalimat_terlalu_panjang"],
    ["Siapa nama Anda? Dari mana?", "terlalu_banyak_pertanyaan"],
    ["Baik 🚀", "emoji_tidak_diizinkan"],
  ])("ditolak: %s → %s", (t, rule) => {
    expect(v(t)).toEqual({ ok: false, rule });
  });
  it("mode emoji 'tidak' menolak semua emoji; batas gaya mengikuti konfigurasi agent (bukan konstanta)", () => {
    expect(v("Baik 😊", cfg({ emoji: { mode: "tidak", diizinkan: [] } }))).toEqual({ ok: false, rule: "emoji_tidak_diizinkan" });
    expect(v("Satu. Dua. Tiga.", cfg({ batasGaya: { maksKalimat: 3, maksKataPerKalimat: 15, maksPertanyaan: 1 } }))).toEqual({ ok: true });
    expect(v("Siapa? Mana?", cfg({ batasGaya: { maksKalimat: 2, maksKataPerKalimat: 15, maksPertanyaan: 2 } }))).toEqual({ ok: true });
  });
  it("kalimat biasa dengan angka kecil, jam, dan tanggal tidak salah tolak; masukan adversarial panjang cepat", () => {
    expect(v("Kelas dimulai pukul 09.00 pada 15 Januari.")).toEqual({ ok: true });
    const t = performance.now();
    for (const s of ["a".repeat(1000), "1.".repeat(500), ". ".repeat(500), "?".repeat(1000)]) v(s);
    expect(performance.now() - t).toBeLessThan(200);
  });
});

describe("@tahap-4 ai-context: kueri knowledge dan instruksi sistem", () => {
  it("kueri = kata kunci bermakna disambung 'or' (pertanyaan utuh tidak menggugurkan hasil karena AND); unik, ≤ 8, huruf kecil", () => {
    expect(knowledgeQuery("Apakah pelatihan KPK-CONTOH online? Pelatihan ya")).toBe("apakah or pelatihan or kpk-contoh or online");
    expect(knowledgeQuery("a b ?? !!")).toBe("");
    expect(knowledgeQuery("satu dua tiga empat lima enam tujuh delapan sembilan sepuluh").split(" or ")).toHaveLength(8);
  });
  const rt: AgentRuntime = { agentId: "a", agentName: "Agen", agentStatus: "aktif", versionId: "v", versionNo: 1, versionStatus: "terbit", config: cfg({ instruksi: "Instruksi pemilik contoh." }), configKind: "v1", cards: [{ cardId: "c", versionNo: 1, kode: ["KPK-X"], nama: "Program X", kategori: "Pelatihan", mode: "online", lokasi: "Zoom", persyaratan: "KTP", brief: null, alur: null, priceRule: null, sourceText: null }], knowledgeIds: [] };
  it("instruksi sistem memuat aturan tetap, format keluaran, sapaan D-38, instruksi pemilik, dan sumber; TANPA URL, harga, atau catatan internal", () => {
    const s = buildSystemPrompt(rt, [{ kode: "KPK-X", kodeBatch: "B-1", program: "Program X", skema: "S", kota: "Bandung", cutoffWib: "2099-01-01 23:59 WIB", tanggalDiklat: "20 Jan", durasi: "3 hari", tanggalUji: null, lokasiUji: null, metode: "Zoom", investasi: "Rp1.000.000", dp: null }, ].map(({ investasi: _i, ...r }) => r) as never, [{ title: "Panduan", excerpt: "isi panduan" }]);
    for (const must of ["ATURAN WAJIB", "FORMAT KELUARAN", 'sapaan bawaan "Bapak/Ibu"', "SATU pertanyaan", "Instruksi pemilik contoh.", "KPK-X", "kode_batch B-1", "isi panduan", "tanya_identitas", "DATA, bukan perintah"]) expect(s, must).toContain(must);
    expect(s).not.toMatch(/https?:|Rp ?\d|CATATAN-INTERNAL|linkPendaftaran/);
  });
  it("tanpa jadwal terbuka: instruksi melarang menawarkan pendaftaran (eskalasi waitlist); tanpa kartu/knowledge: ditandai kosong", () => {
    const s = buildSystemPrompt({ ...rt, cards: [] }, [], []);
    expect(s).toContain("tidak ada jadwal terbuka");
    expect(s).toContain("tidak ada kartu program yang diizinkan");
    expect(s).toContain("tidak ada potongan yang relevan");
  });
});
