/**
 * @tahap-4 G4I-05 (ADR-0042): penanda deterministik permintaan manusia (`minta_manusia`) dan kebutuhan kelompok/lembaga (`lead_b2b`, D-20). Murni (tanpa DB/jaringan).
 * Seluruh kalimat = KARANGAN sintetis (tanpa data pelanggan nyata). Positif: permintaan eksplisit; negatif: menyebut "admin"/angka/kelompok tanpa permintaan, topik materi, kapasitas kelas, riwayat lampau, negasi.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { minimizeRequest } from "@/modules/ai-agents";
import { pendingCustomerTexts } from "@/modules/automation/ai-context";
import { COMPLAINT_OVERRIDABLE, reconcileEscalationReason } from "@/modules/automation/complaint-signals";
import {
  COMPLAINT_FORCE_IDS, GROUP_MARKER_IDS, GROUP_MIN_PARTICIPANTS, HUMAN_MARKER_IDS, detectEscalationSignals, detectGroupNeed, detectHumanRequest, enforceEscalationForAnswer, largestParticipantCount, reasonFromSignals, upgradeWeakReason,
} from "@/modules/automation/escalation-signals";

// Tinjauan 25 Des 2026 (F2): peran generik (staf, konsultan, atasan, manajer, "orang" polos) tidak lagi menjadi sasaran permintaan; tujuh kalimat positif lama di bawah diganti sasaran yang tetap sah
// (admin/petugas/customer service/tim admisi/orang beneran) dan kalimat LAMA-nya dipindahkan ke HUMAN_GENERIC_ROLE (kini diasersi TIDAK terdeteksi). Lihat ADR-0042 §4 dan §6.
const HUMAN_POS: Array<[string, string]> = [
  ["Saya mau bicara dengan manusia", "bicara_manusia"], ["Boleh bicara dengan admin?", "bicara_manusia"], ["Bisa telepon CS?", "bicara_manusia"], ["Mau ngomong sama orang asli dong", "bicara_manusia"],
  ["Pengen chat sama petugas langsung", "bicara_manusia"], ["Saya ingin berbicara dengan admin Anda", "bicara_manusia"], ["Kalau bisa saya mau bicara dengan admin", "bicara_manusia"], ["Mau konsultasi langsung dengan petugas", "bicara_manusia"],
  ["mw ngobrol sm cs", "bicara_manusia"], ["Mohon bisa bicara dengan customer service", "bicara_manusia"], ["Saya minta bicara dengan orang sungguhan", "bicara_manusia"], ["Mau bicara dengan manusia, bukan bot", "bicara_manusia"],
  ["Tolong sambungkan ke admin", "hubungkan_admin"], ["Hubungkan saya ke customer service ya", "hubungkan_admin"], ["Bisa tolong teruskan ke admin?", "hubungkan_admin"], ["Mohon dialihkan ke petugas", "hubungkan_admin"],
  ["Sambungkan chat ini ke CS", "hubungkan_admin"], ["tolong oper ke admin", "hubungkan_admin"], ["Teruskan pertanyaan saya ke tim kemitraan", "hubungkan_admin"], ["Tolong dihubungkan dengan tim admisi", "hubungkan_admin"],
  ["Limpahkan ke admin ya", "hubungkan_admin"], ["tolong disambungkan ke pihak admin", "hubungkan_admin"],
  ["Saya maunya bukan bot", "bukan_bot"], ["Ga mau sama bot, maunya manusia", "bukan_bot"], ["Tidak mau dilayani robot", "bukan_bot"], ["Saya mau yang bukan chatbot", "bukan_bot"], ["gak mau dijawab AI", "bukan_bot"],
  ["Mau dilayani manusia bukan bot", "bukan_bot"], ["tolong jangan bot, saya butuh manusia", "bukan_bot"], ["Tidak suka sama bot, mau manusia", "bukan_bot"],
  ["Saya minta dibalas langsung oleh admin", "dilayani_manusia"], ["Mau dilayani sama orang beneran", "dilayani_manusia"], ["Tolong dijawab oleh CS", "dilayani_manusia"], ["Bisa dibantu langsung oleh petugas?", "dilayani_manusia"],
  ["Mohon ditangani dengan manusia", "dilayani_manusia"], ["mau dihandle oleh admin", "dilayani_manusia"], ["Maunya ditanggapi oleh orang asli", "dilayani_manusia"], ["tolong dibalas oleh petugas", "dilayani_manusia"],
];
const HUMAN_NEG = [
  "admin pendaftarannya buka jam berapa?", "Nomor admin berapa?", "Apakah admin online?", "Bapak admin siapa namanya?", "Link zoom admin yang mana?", "Bisa tanya admin soal pendaftaran?", "Admin bisa dihubungi jam berapa?",
  "tadi saya sudah bicara dengan admin", "Kemarin saya telepon CS tapi tidak diangkat", "tidak perlu bicara dengan admin", "Jangan dihubungkan ke admin dulu", "Saya bukan bot", "Kamu bot ya?", "Apakah ini dibalas oleh AI?",
  "Mau bicara soal jadwal pelatihan", "Bisa bicara soal harga?", "mau bicara dengan orang tua saya dulu", "mau bicara dengan orang lain di kantor", "tamu hotel minta bicara dengan manajer, bagaimana menanganinya?",
  "Materi cara menangani pelanggan yang minta bicara dengan manajer", "Pelatihan CS: bagaimana melayani pelanggan yang ingin bicara dengan manusia?", "Peserta minta bicara dengan admin kelas", "mau tanya jadwal HACCP", "Terima kasih admin",
  "Halo admin", "Saya sudah bicara dengan CS dan sudah jelas", "Chatbot itu apa?", "Customer service itu materi apa saja?",
];
const GROUP_POS: Array<[string, string]> = [
  ["Saya mau daftar 12 orang dari koperasi", "peserta_banyak"], ["Kami 12 orang dari koperasi ingin ikut pelatihan", "peserta_banyak"], ["mau daftarkan 20 karyawan", "peserta_banyak"], ["Bisa untuk 15 peserta?", "peserta_banyak"],
  ["kami dari dinas, 30 pegawai mau sertifikasi", "peserta_banyak"], ["Mau ikutkan dua belas orang", "peserta_banyak"], ["kami berenam mau ikut", "peserta_banyak"], ["10-15 orang mau ikut workshop", "peserta_banyak"],
  ["mau daftar 5 orang", "peserta_banyak"], ["Berapa biaya untuk 20 orang peserta?", "peserta_banyak"], ["ada paket untuk dua puluh orang?", "peserta_banyak"], ["mau daftar 8 org dari kantor", "peserta_banyak"], ["Apakah kelas ini bisa untuk 10 orang?", "peserta_banyak"],
  ["rombongan kami mau ikut kelas", "kelompok"], ["Kelompok tani kami mau belajar", "kelompok"], ["Kami mau daftar secara berkelompok", "kelompok"], ["ada pelatihan massal untuk kami?", "kelompok"], ["mau ikut beramai-ramai dengan komunitas kami", "kelompok"],
  ["Ada in-house training?", "in_house"], ["Kami butuh inhouse untuk perusahaan kami", "in_house"], ["bisa in house di kantor?", "in_house"], ["Bisa datangkan instruktur ke kantor kami?", "in_house"], ["Pelatihan di kantor kami bisa?", "in_house"], ["tolong info In-House training HACCP", "in_house"],
  ["mau pelatihan untuk instansi kami", "untuk_lembaga"], ["Kami butuh pelatihan untuk perusahaan kami", "untuk_lembaga"], ["mau sertifikasi buat koperasi kami", "untuk_lembaga"], ["workshop untuk sekolah kami bisa?", "untuk_lembaga"], ["Pelatihan untuk hotel kami ada?", "untuk_lembaga"],
  ["kami butuh pelatihan untuk seluruh karyawan kami", "lembaga_banyak"], ["mau ikutkan semua pegawai dinas kami", "lembaga_banyak"], ["para guru kami butuh pelatihan", "lembaga_banyak"], ["Seluruh staf ingin ikut sertifikasi", "lembaga_banyak"],
  ["puluhan karyawan kami perlu pelatihan", "lembaga_banyak"], ["Semua anggota koperasi kami mau ikut kelas", "lembaga_banyak"],
];
const GROUP_NEG = [
  "pelatihan untuk 12 jam pelajaran", "Pelatihan 12 hari, jam berapa mulainya?", "daftar 4 orang bisa?", "Saya daftar sendiri", "Mau daftar 1 orang", "Berapa harga pelatihan untuk 1 orang?", "Kelas biasanya berapa orang?",
  "Kapasitas maksimal 25 orang per kelas", "Satu batch isinya 20 orang ya?", "peserta sebelumnya 30 orang ya?", "Kemarin saya ikut pelatihan bareng 10 orang", "tahun lalu kami mengirim 12 orang", "Resep untuk 12 orang bagaimana?",
  "melayani 50 orang tamu hotel", "Materi cara melatih 20 orang karyawan", "Tugas kelompok di kelas ada?", "Ada diskusi kelompok?", "Saya tidak jadi daftar 12 orang", "Bukan in-house, saya perorangan", "orang tua saya mau ikut", "Ada 12 modul?",
  "Kelas dimulai jam 12 siang", "Berapa orang per kelas?", "Pesan nasi kotak untuk 30 orang", "Mau tanya resep nasi kotak untuk 12 orang", "Kami melayani 50 orang setiap hari, bagaimana mengelolanya?", "Saya karyawan di sebuah hotel dan mau ikut pelatihan", "Kantor saya dekat sini", "Pelatihan ini cocok untuk karyawan baru?", "kami dari koperasi, mau tanya jadwal",
];
const idsOf = (t: string) => { const s = detectEscalationSignals([t]); return [...s.human, ...s.group]; };

describe("@tahap-4 G4I-05 — penanda permintaan manusia dan kelompok/lembaga (murni)", () => {
  it("positif: setiap kalimat memuat ID yang diharapkan; setiap ID penanda dipakai ≥ 2 kalimat; ≥ 10 kalimat per kategori", () => {
    for (const [t, id] of [...HUMAN_POS, ...GROUP_POS]) expect(idsOf(t), t).toContain(id);
    for (const id of HUMAN_MARKER_IDS) expect(HUMAN_POS.filter(([, x]) => x === id).length, id).toBeGreaterThanOrEqual(2);
    for (const id of GROUP_MARKER_IDS) expect(GROUP_POS.filter(([, x]) => x === id).length, id).toBeGreaterThanOrEqual(2);
    expect(HUMAN_POS.length).toBeGreaterThanOrEqual(10);
    expect(GROUP_POS.length).toBeGreaterThanOrEqual(10);
  });
  it("negatif: tidak ada penanda permintaan manusia (≥ 10 kalimat), termasuk 'admin pendaftarannya buka jam berapa?'", () => {
    expect(HUMAN_NEG.length).toBeGreaterThanOrEqual(10);
    expect(HUMAN_NEG).toContain("admin pendaftarannya buka jam berapa?");
    for (const t of HUMAN_NEG) expect(detectHumanRequest([t]), t).toEqual([]);
  });
  it("negatif: tidak ada penanda kelompok/lembaga (≥ 10 kalimat), termasuk 'pelatihan untuk 12 jam pelajaran'", () => {
    expect(GROUP_NEG.length).toBeGreaterThanOrEqual(10);
    expect(GROUP_NEG).toContain("pelatihan untuk 12 jam pelajaran");
    for (const t of GROUP_NEG) expect(detectGroupNeed([t]), t).toEqual([]);
  });
  it("ambang D-20: 5 peserta ke atas; 4 ke bawah tidak (angka dan kata)", () => {
    expect(GROUP_MIN_PARTICIPANTS).toBe(5);
    for (const [n, w] of [[5, "lima"], [6, "enam"], [10, "sepuluh"], [11, "sebelas"], [12, "dua belas"], [20, "dua puluh"]] as const) {
      expect(detectGroupNeed([`mau daftar ${n} orang`]), `${n}`).toContain("peserta_banyak");
      expect(detectGroupNeed([`mau daftar ${w} orang`]), w).toContain("peserta_banyak");
    }
    for (const [n, w] of [[1, "satu"], [2, "dua"], [3, "tiga"], [4, "empat"]] as const) {
      expect(detectGroupNeed([`mau daftar ${n} orang`]), `${n}`).toEqual([]);
      expect(detectGroupNeed([`mau daftar ${w} orang`]), w).toEqual([]);
    }
  });
  it("ketahanan: huruf besar, huruf berulang, ejaan informal, karakter tak terlihat, URL, dan teks sangat panjang tidak menggagalkan atau memperlambat", () => {
    expect(detectHumanRequest(["SAYA MAU BICARA DENGAN MANUSIA!!!"])).toContain("bicara_manusia");
    expect(detectHumanRequest(["mauuu bicaraaa dengan adminnn"])).toContain("bicara_manusia");
    expect(detectHumanRequest(["mau bi\u200bcara dengan manusia"])).toContain("bicara_manusia");
    expect(detectGroupNeed(["mau daftar 12orang"])).toContain("peserta_banyak");
    expect(detectGroupNeed(["info https://contoh.invalid/x kami mau daftar 12 orang"])).toContain("peserta_banyak");
    const t0 = Date.now();
    for (const t of ["a ".repeat(5000), "mau bicara ".repeat(300), "kami ".repeat(400) + "12 orang", `${"dua ".repeat(300)}orang`]) { detectEscalationSignals([t]); }
    expect(Date.now() - t0).toBeLessThan(2000);
  });
  it("teks dipotong 1500 karakter per pesan: penanda setelah karakter ke-1500 tidak terdeteksi (batas jujur ADR-0042 §6)", () => {
    expect(detectHumanRequest([`${"x ".repeat(760)}mau bicara dengan manusia`])).toEqual([]);
  });
  it("prioritas alasan: lead_b2b > keluhan > minta_manusia; tanpa penanda = null", () => {
    expect(reasonFromSignals(detectEscalationSignals(["mau bicara dengan admin, kami 12 orang mau daftar"]))).toBe("lead_b2b");
    expect(reasonFromSignals(detectEscalationSignals(["mau komplain, tolong sambungkan ke admin"]))).toBe("keluhan");
    expect(reasonFromSignals(detectEscalationSignals(["tolong sambungkan ke admin"]))).toBe("minta_manusia");
    expect(reasonFromSignals(detectEscalationSignals(["Admin, buka jam berapa?"]))).toBeNull();
    expect(reasonFromSignals(detectEscalationSignals(["Mau komplain"]))).toBe("keluhan");
  });
  it("model memutuskan `jawab` ⇒ KODE mengeskalasi dengan alasan benar (tiga reproduksi auditor); tanpa penanda ⇒ null (jawaban berjalan)", () => {
    expect(enforceEscalationForAnswer(["mau bicara dengan manusia, bukan bot"])).toMatchObject({ reason: "minta_manusia" });
    expect(enforceEscalationForAnswer(["mau komplain"])).toMatchObject({ reason: "keluhan" });
    expect(enforceEscalationForAnswer(["mau daftar 12 orang dari koperasi"])).toMatchObject({ reason: "lead_b2b" });
    expect(enforceEscalationForAnswer(["admin pendaftarannya buka jam berapa?"])).toBeNull();
    expect(enforceEscalationForAnswer(["pelatihan untuk 12 jam pelajaran"])).toBeNull();
    const r = enforceEscalationForAnswer(["mau daftar 12 orang dari koperasi"])!;
    expect(r.ids).toEqual(["peserta_banyak"]); // hanya ID, bukan isi chat
    expect(JSON.stringify(r)).not.toContain("koperasi");
  });
  it("alasan 'lemah' pilihan model dinaikkan; alasan prioritas pilihan model tidak pernah ditimpa; U7-01 tidak berubah", () => {
    const up = (model: string, text: string) => upgradeWeakReason(reconcileEscalationReason(model as never, [text]), [text]);
    for (const weak of COMPLAINT_OVERRIDABLE) {
      expect(up(weak, "mau daftar 12 orang dari koperasi"), weak).toMatchObject({ reason: "lead_b2b", overridden: true, modelReason: weak });
      expect(up(weak, "tolong sambungkan ke admin"), weak).toMatchObject({ reason: "minta_manusia", overridden: true });
      expect(up(weak, "Link kelas belum saya terima"), weak).toMatchObject({ reason: "keluhan", overridden: true }); // U7-01 tetap
      expect(up(weak, "admin pendaftarannya buka jam berapa?"), weak).toMatchObject({ reason: weak === "tidak_dikenal" ? "tidak_dikenal" : weak, overridden: false });
    }
    for (const strong of ["tanya_identitas", "komersial", "waitlist", "haccp_akhir", "batas_balasan_ai", "keluhan", "minta_manusia", "lead_b2b", "lampiran"]) {
      expect(up(strong, "mau daftar 12 orang dari koperasi"), strong).toMatchObject({ reason: strong, overridden: false });
    }
    expect(up("bantuan_pendaftaran", "mau komplain, kami 12 orang mau daftar").reason).toBe("lead_b2b");
  });
  it("struktur: modul murni (hanya impor tipe ai-agents + complaint-signals), tanpa DB/env/jaringan; complaint-signals tidak diubah impornya", () => {
    const src = readFileSync("src/modules/automation/escalation-signals.ts", "utf8");
    expect([...src.matchAll(/^import .*$/gm)].map((m) => m[0])).toEqual([
      'import type { EscalationReason } from "@/modules/ai-agents";',
      'import { COMPLAINT_OVERRIDABLE, detectComplaintMarkers, prepComplaintText, type ComplaintMarkerId, type ReasonReconciliation } from "./complaint-signals";',
    ]);
    expect(src).not.toMatch(/getDb|getEnv|fetch\(|process\.env/);
    expect(src).not.toMatch(/\*\s*\+|\+\s*\)\s*\*|\{\d+,\}/); // tanpa kuantifikator tak terbatas bersarang / {n,}
    const decide = readFileSync("src/modules/automation/ai-decide.ts", "utf8");
    const iKel = decide.indexOf("upgradeWeakReason(rec, pendingCustomerTexts(ctx.turns))");
    const iJwb = decide.indexOf("enforceEscalationForAnswer(pendingCustomerTexts(ctx.turns))");
    const iGate = decide.indexOf("// ── Gerbang nama+kota");
    expect(iKel).toBeGreaterThan(decide.indexOf("reconcileEscalationReason(decision.alasan, pendingCustomerTexts(ctx.turns))"));
    expect(iJwb).toBeGreaterThan(iKel);
    expect(iJwb).toBeLessThan(iGate);
    expect(decide).toContain("penandaEskalasi:");
  });
});

// ═══ Perbaikan temuan tinjauan multi-agen 25 Des 2026 (ADR-0042 "Tinjauan multi-agen"; BUKAN audit independen). Seluruh kalimat = karangan sintetis. ═══
/** Kalimat positif LAMA yang memakai peran generik; kini sengaja TIDAK terdeteksi (jatuh ke jalur model), lihat ADR-0042 §6. */
const HUMAN_GENERIC_ROLE = [
  "Saya ingin berbicara dengan staf Anda", "Mau konsultasi langsung dengan konsultan", "Mohon bisa bicara dengan atasan", "Tolong dihubungkan dengan manajer", "Limpahkan ke atasan ya", "Mau dilayani sama orang", "tolong dibalas oleh staf",
  "Mau bicara dengan pimpinan", "Boleh bicara dengan tim?", "Bisa bicara dengan pegawai atau karyawan?", "Tolong sambungkan ke marketing",
];
/** F1: menolak sebuah PROGRAM/topik bukan menolak bot. */
const BOT_NEG = [
  "saya tidak mau ikut program yang online", "gak mau program yang mahal", "tanpa mesin", "Saya mau yang tanpa mesin", "bukan program X", "saya mau yang bukan program online", "saya mau yang bukan otomatis", "tidak mau sistem yang rumit",
  "saya tidak mau ikut pelatihan AI", "tidak mau belajar AI", "Saya mau pelatihan yang bukan AI",
];
/** F2: pihak milik pelanggan (atasan/tim/pimpinan SAYA), kata kerja serah/teruskan/oper bersubjek orang pertama, dan peran generik. */
const OWNERSHIP_NEG = [
  "Saya diskusikan dulu dengan atasan saya ya", "Saya mau diskusi dengan atasan saya dulu", "Saya perlu bicara dengan pimpinan saya", "Boleh saya diskusi dengan tim saya dulu?", "Mau diskusi sama orang kantor dulu",
  "Nanti saya teruskan ke atasan saya ya", "Nanti saya oper ke tim HR", "Keputusan akhir kami serahkan ke pimpinan", "Mau dibantu oleh tim IT kami dulu untuk akses zoom",
  "Nanti saya teruskan ke admin ya", "kami serahkan ke tim marketing", "Saya mau diskusi dengan admin kami dulu", "mau bicara dengan cs kantor", "Saya perlu bicara dengan manajer saya",
];
/** F2: permintaan sah yang memuat kata ganti orang pertama tetapi BUKAN pemilik sasaran/pelaku penerusan. */
const OWNERSHIP_POS: Array<[string, string]> = [
  ["saya minta teruskan ke admin", "hubungkan_admin"], ["saya minta dihubungkan ke admin", "hubungkan_admin"], ["Kami mau bicara dengan admin", "bicara_manusia"], ["Tolong sambungkan saya ke tim kemitraan", "hubungkan_admin"],
  ["Saya mau dilayani sama orang asli", "dilayani_manusia"], ["Boleh saya telepon CS?", "bicara_manusia"],
];
/** F3: partikel tanya informal ("bisa gak ...?") BUKAN negasi. */
const QUESTION_PARTICLE_POS: Array<[string, string]> = [
  ["bisa gak daftar 12 orang?", "peserta_banyak"], ["bisa ga ngomong sama CS", "bicara_manusia"], ["bisa nggak telepon admin?", "bicara_manusia"], ["ada diskon gak kalau daftar 10 orang?", "peserta_banyak"],
  ["Bisa gak sambungkan ke admin?", "hubungkan_admin"], ["boleh gak bicara dengan admin langsung", "bicara_manusia"], ["bisa ngga kami daftar 15 orang?", "peserta_banyak"], ["Boleh nggak bicara dengan manusia?", "bicara_manusia"],
  ["daftar 12 orang ya gak?", "peserta_banyak"], ["apa gak bisa bicara dengan admin?", "bicara_manusia"], ["kalau daftar 10 orang ada diskon ga?", "peserta_banyak"],
];
/** F3: negasi SUNGGUHAN dengan ejaan informal tetap menolak. */
const INFORMAL_NEGATION_NEG = ["gak bisa bicara dengan admin", "ga mau bicara dengan admin", "nggak perlu dihubungkan ke admin", "mau ikut tapi gak bisa bicara dengan admin", "jangan sambungkan ke admin", "gak jadi daftar 12 orang", "enggak mau dibalas oleh admin"];
/** F8: penanda keluhan LEMAH tidak boleh memaksa eskalasi pada keputusan `jawab`. */
const WEAK_COMPLAINT_NEG = [
  "Responnya lama banget ya kak, tapi gapapa. Jadwal HACCP kapan?", "Saya tidak puas dengan harganya, ada yang lebih murah?", "Link zoom nya tidak bisa dibuka di HP saya, apa harus pakai laptop?",
  "Saya kecewa dengan pelayanannya", "kok belum ada kabar ya",
];

describe("@tahap-4 G4I-05 tinjauan F1: 'program/mesin/otomatis/sistem' bukan sinonim bot", () => {
  it(`${BOT_NEG.length} kalimat penolakan program/topik/mesin ⇒ tanpa penanda manusia`, () => {
    for (const t of BOT_NEG) expect(detectHumanRequest([t]), t).toEqual([]);
    for (const t of BOT_NEG) expect(enforceEscalationForAnswer([t]), t).toBeNull();
  });
  it("menolak bot sungguhan tetap terdeteksi (bot/robot/chatbot/AI)", () => {
    for (const t of ["tidak mau dijawab AI", "Ga mau sama bot, maunya manusia", "Tidak mau dilayani robot", "Saya mau yang bukan chatbot", "Saya maunya bukan bot"]) expect(detectHumanRequest([t]), t).toContain("bukan_bot");
  });
});

describe("@tahap-4 G4I-05 tinjauan F2: sasaran permintaan ketat dan penjaga kepemilikan", () => {
  it(`peran generik lama (${HUMAN_GENERIC_ROLE.length} kalimat: staf/konsultan/atasan/manajer/pimpinan/tim/pegawai/marketing/orang polos) tidak lagi terdeteksi (batas jujur ADR-0042 §6)`, () => {
    for (const t of HUMAN_GENERIC_ROLE) expect(detectHumanRequest([t]), t).toEqual([]);
  });
  it(`${OWNERSHIP_NEG.length} kalimat milik pelanggan / penerusan oleh pelanggan sendiri ⇒ tanpa penanda manusia`, () => {
    for (const t of OWNERSHIP_NEG) { expect(detectHumanRequest([t]), t).toEqual([]); expect(enforceEscalationForAnswer([t]), t).toBeNull(); }
  });
  it("permintaan sah dengan kata ganti orang pertama (bukan pemilik sasaran, bukan pelaku penerusan) tetap terdeteksi", () => {
    for (const [t, id] of OWNERSHIP_POS) expect(detectHumanRequest([t]), t).toContain(id);
  });
  it("pengaman kepemilikan tidak dapat dilewati dengan variasi spasi/huruf besar/ejaan: 'ADMIN   KAMI', 'Customer Service saya', 'cs  kantor'", () => {
    for (const t of ["mau bicara dengan ADMIN   KAMI", "mau bicara dengan Customer Service saya", "mau bicara dengan cs  kantor", "mau bicara dengan adminnya kami", "mau bicara dengan tim kemitraan perusahaan"]) expect(detectHumanRequest([t]), t).toEqual([]);
  });
});

describe("@tahap-4 G4I-05 tinjauan F3: partikel tanya informal ('bisa gak ...?') bukan negasi", () => {
  it(`${QUESTION_PARTICLE_POS.length} kalimat 'bisa/boleh/ada/apa + gak|ga|nggak|ngga' ⇒ penanda terdeteksi`, () => {
    for (const [t, id] of QUESTION_PARTICLE_POS) expect(idsOf(t), t).toContain(id);
  });
  it(`${INFORMAL_NEGATION_NEG.length} negasi sungguhan berejaan informal tetap menolak`, () => {
    for (const t of INFORMAL_NEGATION_NEG) expect(idsOf(t), t).toEqual([]);
  });
});

describe("@tahap-4 G4I-05 tinjauan F8: jalur PAKSA hanya memakai penanda keluhan KUAT", () => {
  it(`${WEAK_COMPLAINT_NEG.length} kalimat dengan penanda keluhan lemah + model menjawab ⇒ tidak memaksa eskalasi (penanda tetap terdeteksi oleh U7-01)`, () => {
    for (const t of WEAK_COMPLAINT_NEG) { expect(detectEscalationSignals([t]).complaint.length, t).toBeGreaterThan(0); expect(enforceEscalationForAnswer([t]), t).toBeNull(); }
  });
  it("penanda kuat tetap memaksa: komplain, belum_terima, sudah_bayar_tapi, objek_belum, jadwal_berubah_tanpa_info", () => {
    for (const [t, id] of [["mau komplain", "komplain"], ["Link kelas belum saya terima", "belum_terima"], ["Saya sudah bayar tapi tidak bisa masuk grup", "sudah_bayar_tapi"], ["Sertifikat saya belum dikirim", "objek_belum"], ["jadwalnya diganti tanpa pemberitahuan sama sekali", "jadwal_berubah_tanpa_info"]] as const) {
      expect(enforceEscalationForAnswer([t]), t).toMatchObject({ reason: "keluhan" });
      expect(enforceEscalationForAnswer([t])!.signals.complaint, t).toContain(id);
    }
    expect([...COMPLAINT_FORCE_IDS].sort()).toEqual(["belum_terima", "jadwal_berubah_tanpa_info", "komplain", "objek_belum", "sudah_bayar_tapi"]);
  });
  it("penanda LEMAH tetap menaikkan alasan lemah pada keputusan ESKALASI model (perilaku U7-01 tidak berubah); kuat vs lemah dibedakan hanya pada jalur paksa", () => {
    const up = (model: string, text: string) => upgradeWeakReason(reconcileEscalationReason(model as never, [text]), [text]);
    for (const weak of ["bantuan_pendaftaran", "default", "di_luar_knowledge"]) {
      expect(up(weak, "Saya kecewa dengan pelayanannya"), weak).toMatchObject({ reason: "keluhan", overridden: true });
      expect(up(weak, "Responnya lama banget ya kak, tapi gapapa. Jadwal HACCP kapan?"), weak).toMatchObject({ reason: "keluhan", overridden: true });
    }
    expect(reconcileEscalationReason("bantuan_pendaftaran", ["Saya kecewa dengan pelayanannya"])).toMatchObject({ reason: "keluhan", overridden: true, markers: ["kecewa"] });
  });
});

describe("@tahap-4 G4I-05 tinjauan F7: fakta yang sudah dihitung kode dibawa ke ringkasan eskalasi paksa", () => {
  it("jumlah peserta TERBESAR yang disebut (angka/kata) dilaporkan apa adanya; perkiraan memakai kata yang diketik, bukan angka karangan; tanpa jumlah ⇒ null", () => {
    expect(largestParticipantCount(["Saya mau daftar 12 orang dari koperasi dan 30 orang dari dinas"])).toEqual({ value: 30, label: "30" });
    expect(largestParticipantCount(["mau daftar dua belas orang"])).toEqual({ value: 12, label: "12" });
    expect(largestParticipantCount(["kami berlima mau ikut kelas"])).toEqual({ value: 5, label: "5" });
    expect(largestParticipantCount(["kami butuh pelatihan untuk puluhan karyawan"])).toEqual({ value: 20, label: "puluhan" });
    expect(largestParticipantCount(["mau bicara dengan admin"])).toBeNull();
    expect(largestParticipantCount(["Mau daftar 4 orang", "kapasitas maksimal 25 orang per kelas"])).toBeNull();
  });
  it("enforceEscalationForAnswer membawa jumlahPeserta hanya bila penanda peserta_banyak ada", () => {
    expect(enforceEscalationForAnswer(["mau daftar 12 orang dari koperasi"])).toMatchObject({ reason: "lead_b2b", jumlahPeserta: "12" });
    expect(enforceEscalationForAnswer(["Halo", "mau daftar 8 orang", "tadi kami 30 orang"])).toMatchObject({ reason: "lead_b2b", jumlahPeserta: "8" });
    expect(enforceEscalationForAnswer(["rombongan kami mau ikut kelas"])).toMatchObject({ reason: "lead_b2b", jumlahPeserta: null });
    expect(enforceEscalationForAnswer(["mau komplain"])).toMatchObject({ reason: "keluhan", jumlahPeserta: null });
  });
});

describe("@tahap-4 G4I-05 tinjauan F9(b): 'seluruh karyawan kami' perlu kata maksud", () => {
  it("frasa polos tanpa kata maksud TIDAK terdeteksi (koreksi contoh ADR/komentar); dengan kata maksud ⇒ lembaga_banyak", () => {
    for (const t of ["seluruh karyawan kami", "Untuk seluruh karyawan kami, bisa?"]) expect(detectGroupNeed([t]), t).toEqual([]);
    for (const t of ["kami butuh pelatihan untuk seluruh karyawan kami", "mau ikutkan seluruh karyawan kami", "kami perlu training untuk semua pegawai kami"]) expect(detectGroupNeed([t]), t).toContain("lembaga_banyak");
  });
});

describe("@tahap-4 G4I-05 tinjauan F4: giliran tidak layak (history/sebelum batas/terlalu lama) tidak dihitung sebagai 'pesan yang sedang dijawab'", () => {
  it("pendingCustomerTexts melewati giliran user bertanda `ineligible`; giliran tanpa tanda (simulator/set uji) = layak; pemisah assistant tetap memutus rentetan", () => {
    const turns = [
      { role: "user", content: "mau komplain", ineligible: true }, { role: "user", content: "jadwal HACCP kapan?" },
    ] as never;
    expect(pendingCustomerTexts(turns)).toEqual(["jadwal HACCP kapan?"]);
    expect(pendingCustomerTexts([{ role: "user", content: "a" }, { role: "user", content: "b" }] as never)).toEqual(["a", "b"]);
    expect(pendingCustomerTexts([{ role: "user", content: "x" }, { role: "assistant", content: "y" }, { role: "user", content: "z", ineligible: true }] as never)).toEqual([]);
    expect(pendingCustomerTexts([{ role: "user", content: "lama", ineligible: true }, { role: "assistant", content: "balasan" }, { role: "user", content: "baru" }] as never)).toEqual(["baru"]);
  });
  it("hasil: history pelanggan bertanda + pesan netral ⇒ tidak ada penanda (jalur paksa null); tanpa tanda ⇒ memaksa seperti sebelumnya", () => {
    const marked = [{ role: "user", content: "mau bicara dengan admin", ineligible: true }, { role: "user", content: "jadwal HACCP bulan depan kapan?" }] as never;
    const unmarked = [{ role: "user", content: "mau bicara dengan admin" }, { role: "user", content: "jadwal HACCP bulan depan kapan?" }] as never;
    expect(enforceEscalationForAnswer(pendingCustomerTexts(marked))).toBeNull();
    expect(enforceEscalationForAnswer(pendingCustomerTexts(unmarked))).toMatchObject({ reason: "minta_manusia" });
  });
  it("properti `ineligible` TIDAK ikut ke permintaan provider: minimizeRequest hanya meneruskan role+content untuk pesan non-system", () => {
    const { request } = minimizeRequest({ model: "m", maxTokens: 10, messages: [{ role: "system", content: "s" }, { role: "user", content: "mau komplain", ineligible: true } as never, { role: "assistant", content: "ok" }] });
    for (const m of request.messages.filter((x) => x.role !== "system")) expect(Object.keys(m).sort(), m.content).toEqual(["content", "role"]);
  });
  it("struktur: buildContext menandai pesan masuk tidak layak memakai evaluateEligibility (aturan yang sama dengan job/titik komit/loadPendingBurst); pendingCustomerTexts menyaring tanda", () => {
    const ctx = readFileSync("src/modules/automation/ai-context.ts", "utf8");
    expect(ctx).toContain('import { evaluateEligibility } from "@/modules/conversations-messages";');
    expect(ctx).toMatch(/evaluateEligibility\(\{ aiStatus: "aktif", aiBoundaryAt,/);
    expect(ctx).toContain("ineligible: true as const");
    expect(ctx).toMatch(/if \(!turns\[i\]!\.ineligible\)/);
    const decide = readFileSync("src/modules/automation/ai-decide.ts", "utf8");
    expect(decide).toContain("enforceEscalationForAnswer(pendingCustomerTexts(ctx.turns))"); // ai-decide tidak memegang daftar pesan sendiri: tanda dibawa pada giliran konteks
  });
});
