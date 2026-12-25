/**
 * @tahap-4 G4I-05 (ADR-0042): penanda deterministik permintaan manusia (`minta_manusia`) dan kebutuhan kelompok/lembaga (`lead_b2b`, D-20). Murni (tanpa DB/jaringan).
 * Seluruh kalimat = KARANGAN sintetis (tanpa data pelanggan nyata). Positif: permintaan eksplisit; negatif: menyebut "admin"/angka/kelompok tanpa permintaan, topik materi, kapasitas kelas, riwayat lampau, negasi.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { COMPLAINT_OVERRIDABLE, reconcileEscalationReason } from "@/modules/automation/complaint-signals";
import {
  GROUP_MARKER_IDS, GROUP_MIN_PARTICIPANTS, HUMAN_MARKER_IDS, detectEscalationSignals, detectGroupNeed, detectHumanRequest, enforceEscalationForAnswer, reasonFromSignals, upgradeWeakReason,
} from "@/modules/automation/escalation-signals";

const HUMAN_POS: Array<[string, string]> = [
  ["Saya mau bicara dengan manusia", "bicara_manusia"], ["Boleh bicara dengan admin?", "bicara_manusia"], ["Bisa telepon CS?", "bicara_manusia"], ["Mau ngomong sama orang asli dong", "bicara_manusia"],
  ["Pengen chat sama petugas langsung", "bicara_manusia"], ["Saya ingin berbicara dengan staf Anda", "bicara_manusia"], ["Kalau bisa saya mau bicara dengan admin", "bicara_manusia"], ["Mau konsultasi langsung dengan konsultan", "bicara_manusia"],
  ["mw ngobrol sm cs", "bicara_manusia"], ["Mohon bisa bicara dengan atasan", "bicara_manusia"], ["Saya minta bicara dengan orang sungguhan", "bicara_manusia"], ["Mau bicara dengan manusia, bukan bot", "bicara_manusia"],
  ["Tolong sambungkan ke admin", "hubungkan_admin"], ["Hubungkan saya ke customer service ya", "hubungkan_admin"], ["Bisa tolong teruskan ke admin?", "hubungkan_admin"], ["Mohon dialihkan ke petugas", "hubungkan_admin"],
  ["Sambungkan chat ini ke CS", "hubungkan_admin"], ["tolong oper ke admin", "hubungkan_admin"], ["Teruskan pertanyaan saya ke tim kemitraan", "hubungkan_admin"], ["Tolong dihubungkan dengan manajer", "hubungkan_admin"],
  ["Limpahkan ke atasan ya", "hubungkan_admin"], ["tolong disambungkan ke pihak admin", "hubungkan_admin"],
  ["Saya maunya bukan bot", "bukan_bot"], ["Ga mau sama bot, maunya manusia", "bukan_bot"], ["Tidak mau dilayani robot", "bukan_bot"], ["Saya mau yang bukan chatbot", "bukan_bot"], ["gak mau dijawab AI", "bukan_bot"],
  ["Mau dilayani manusia bukan bot", "bukan_bot"], ["tolong jangan bot, saya butuh manusia", "bukan_bot"], ["Tidak suka sama bot, mau manusia", "bukan_bot"],
  ["Saya minta dibalas langsung oleh admin", "dilayani_manusia"], ["Mau dilayani sama orang", "dilayani_manusia"], ["Tolong dijawab oleh CS", "dilayani_manusia"], ["Bisa dibantu langsung oleh petugas?", "dilayani_manusia"],
  ["Mohon ditangani dengan manusia", "dilayani_manusia"], ["mau dihandle oleh admin", "dilayani_manusia"], ["Maunya ditanggapi oleh orang asli", "dilayani_manusia"], ["tolong dibalas oleh staf", "dilayani_manusia"],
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
