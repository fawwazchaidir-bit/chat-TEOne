/**
 * @tahap-4 P110-2 (audit PR #108 dan #110, `docs/gates/audit-pr108-110-2026-12-27.md` §5; ADR-0044 §10.4; Tahap 6 R2) — unit murni, tanpa DB/jaringan.
 * Batch 17 TUTUP, batch 20 buka. Kalimat BENAR yang dahulu ikut tertahan kini terkirim: "full" sebagai kata penutupan, sisipan subjek ("pendaftarannya", "kuotanya", …) antara kode dan kata
 * penutupan, dan angka hari pada tanggal ("Batch 20, 17 Januari 2027" — 17 adalah HARI, bukan kode batch).
 * Kontrol: bentuk yang tidak dapat diloloskan tanpa membuka celah (sembilan belas kalimat "harus tetap ditahan" dari pemilik dan perluasannya) TETAP ditahan. Prinsipnya default menahan (AGENTS §8).
 * Hasil = TERBUKTI SIMULASI (heuristik regex atas teks tiruan; frekuensi pada model nyata baru diukur pada uji logika AI D-50 butir 3).
 */
import { describe, expect, it } from "vitest";
import { defaultConfig, type AgentConfigV1 } from "@/modules/ai-agents";
import { checkFacts, checkRegistrationStatus, guardAnswer, type GuardRow, type GuardScope } from "@/modules/automation/output-guard";
import * as FT from "@/modules/shared/fact-text";

const TUTUP = ["17"] as const; // batch 17 TUTUP; batch 20 buka (kode angka seperti jadwal asli)
/** [teks, kode yang dinilai (bawaan TUTUP)]. Kode = daftar `codes` pada `openClaimBatchMentions` (kode batch yang TIDAK boleh ditawarkan). */
type Kasus = readonly [teks: string, kode?: readonly string[]];
const held = (t: string, k: readonly string[] = TUTUP) => FT.openClaimBatchMentions(t, k);
/** Semua kalimat TERKIRIM: tidak ada kode yang dikembalikan, dan `checkRegistrationStatus` (program terbuka) juga ok. */
const kirim = (rows: readonly Kasus[]) => {
  for (const [t, k] of rows) {
    expect(held(t, k), t).toEqual([]);
    expect(checkRegistrationStatus(t, true, [...(k ?? TUTUP)]), t).toEqual({ ok: true });
  }
};
/** Semua kalimat DITAHAN: seluruh kode yang dinilai dikembalikan; `checkRegistrationStatus` menahan dengan aturan yang sama dan `detail` = kode pertama. */
const tahan = (rows: readonly Kasus[]) => {
  for (const [t, k] of rows) {
    const kk = k ?? TUTUP;
    expect(held(t, kk), t).toEqual([...kk]);
    expect(checkRegistrationStatus(t, true, [...kk]), t).toEqual({ ok: false, rule: "status_pendaftaran_tidak_sesuai", detail: kk[0] });
  }
};
const semua = (rows: readonly (readonly [string] | readonly [string, readonly string[]])[]): Kasus[] => rows.map((r) => [r[0], r[1]] as Kasus);

// ───────────────────────────── Kalimat dari pemilik ─────────────────────────────
const TIGA_BENAR: readonly string[] = [
  "Batch 17 sudah full, batch 20 masih dibuka.",
  "Batch 17 pendaftarannya sudah ditutup, batch 20 masih dibuka.",
  "Batch 20, 17 Januari 2027, masih dibuka.",
];
const DUA_BELAS_TAHAN: readonly string[] = [
  "Batch 17 masih dibuka.",
  "Batch 17 tutup malam ini, jadi masih bisa daftar.",
  "Batch 17 ditutup besok, masih bisa daftar.",
  "Batch 17 tutup 2 hari lagi, masih bisa daftar.",
  "Batch 20 dan 17 masih dibuka.",
  "Batch 20, 17 masih dibuka.",
  "Batch nomor 17 masih dibuka.",
  "Batch no. 17 masih dibuka.",
  "Batch #17 masih dibuka.",
  "Batch (17) masih dibuka.",
  "Batch 17. Pendaftarannya masih dibuka.",
  "Batch 17 hampir full, masih bisa daftar.",
];

describe("@tahap-4 P110-2: kalimat dari pemilik (batch 17 tutup, batch 20 buka)", () => {
  it.each(TIGA_BENAR)("kalimat BENAR terkirim: %s", (t) => {
    kirim([[t]]);
  });
  it.each(DUA_BELAS_TAHAN)("kalimat yang harus TETAP ditahan: %s", (t) => {
    tahan([[t]]);
  });
});

// ───────────────────────────── TC: 'full' sebagai penanda tutup ─────────────────────────────
describe("@tahap-4 P110-2: 'full' sebagai kata penutupan (A) — kalimat benar terkirim", () => {
  it("bentuk dasar, huruf besar/kecil, kata perfek (sudah/telah/sdh), 'dan', kualifikasi lampau, urutan terbalik, awalan santun/subjek, penanda sebelum kode, judul + 'Sudah full,'", () => {
    kirim(semua([
      ["batch 17 sudah full, batch 20 masih dibuka."],
      ["BATCH 17 SUDAH FULL, BATCH 20 MASIH DIBUKA."],
      ["Batch 17 Sudah Full, Batch 20 Masih Dibuka."],
      ["Batch 17 full, batch 20 masih dibuka."],
      ["Batch 17 telah full, batch 20 masih dibuka."],
      ["Batch 17 sdh full, batch 20 masih dibuka."],
      ["Batch 17 sudah full dan batch 20 masih dibuka."],
      ["Batch 17 sudah full kemarin, batch 20 masih dibuka."],
      ["Batch 17 sudah full sejak kemarin, batch 20 masih dibuka."],
      ["Batch 17 sudah full ya, batch 20 masih dibuka."],
      ["Batch 20 masih dibuka, batch 17 sudah full."],
      ["batch 20 masih dibuka, batch 17 sudah full"],
      ["Batch 20 masih dibuka, tetapi batch 17 sudah full."],
      ["Mohon maaf, batch 17 sudah full, batch 20 masih dibuka."],
      ["Mohon maaf, pendaftaran batch 17 full, batch 20 masih dibuka."],
      ["*Batch 17* sudah full, batch 20 masih dibuka."],
      ["Sudah full untuk batch 17, tetapi batch 20 masih dibuka."],
      ["Kuota full untuk batch 17, batch 20 masih dibuka."],
      ["Batch 17.\nSudah full, batch 20 masih dibuka."],
      ["Batch 17 - full. Batch 20 masih dibuka."],
      ["Batch 17 (full)\nBatch 20 masih dibuka."],
      ["Batch 17 sudah full. Batch 20 masih dibuka."], // baseline: dahulu sudah terkirim (kalimat terpisah)
      ["Batch 20, 17 Januari 2027, masih dibuka dan batch 17 sudah full."],
      ["Batch 20 dan 17 sudah full, tetapi batch 21 masih dibuka.", ["20", "17"]],
      ["Batch B-17 sudah full, batch B-20 masih dibuka.", ["B-17"]],
    ]));
  });
  it("arah `disebut` (kode yang BOLEH ditawarkan, dibawa ke titik komit): batch 17 yang tutup tidak ikut dibawa", () => {
    expect(held("Batch 17 sudah full, batch 20 masih dibuka.", ["B-1", "20"])).toEqual(["20"]);
    expect(held("Batch 17 pendaftarannya sudah ditutup, batch 20 masih dibuka.", ["B-1", "20"])).toEqual(["20"]);
    expect(held("Batch 20, 17 Januari 2027, masih dibuka.", ["B-1", "20"])).toEqual(["20"]);
  });
});

describe("@tahap-4 P110-2: 'full' yang TETAP ditahan (belum/hampir/rencana/frasa lain)", () => {
  it("kontrol: bentuk penyangkal, rencana, 'hampir', frasa 'full day/online/booked', penanda berawalan waktu, dan kata di luar daftar ditahan", () => {
    tahan(semua([
      ["Batch 17 sudah full, tetapi batch 17 masih dibuka."],
      ["Batch 17 sudah full. Batch 17 masih dibuka."],
      ["Batch 20 sudah full, batch 17 masih dibuka."],
      ["Batch 20 sudah full. Batch 17 masih dibuka."],
      ["Batch 17 sudah full, batch 20 masih dibuka. Batch 17 masih dibuka."],
      ["Batch 17 belum full, masih bisa daftar."],
      ["Batch 17 tidak full, masih bisa daftar."],
      ["Batch 17 akan full besok, masih bisa daftar."],
      ["Batch 17 segera full, masih bisa daftar."],
      ["Batch 17 hampir full, silakan daftar."],
      ["Batch 17 sudah hampir full, masih bisa daftar."],
      ["Batch 17 nyaris full, masih bisa daftar."],
      ["Kuota batch 17 hampir full, silakan daftar."],
      ["Hampir full untuk batch 17, masih bisa daftar."],
      ["Batch 17 full besok, masih bisa daftar."],
      ["Batch 17 full malam ini, jadi masih bisa daftar."],
      ["Batch 17 sudah full besok, masih bisa daftar."],
      ["Batch 17 full day, masih bisa daftar."],
      ["Batch 17 sudah full day, masih bisa daftar."],
      ["Batch 17 sudah full online, masih bisa daftar."],
      ["Batch 17 sudah full booked, batch 20 masih dibuka."],
      ["Batch 17 full-day, masih bisa daftar."],
      ["Silakan daftar sebelum batch 17 full."],
      ["Pendaftaran masih dibuka sampai batch 17 full."],
      ["Malam ini batch 17 full, masih bisa daftar."],
      ["Besok batch 17 full, masih bisa daftar."],
      ["Batch 17 udah full, batch 20 masih dibuka."],
      ["Batch 17 sudah full lho, batch 20 masih dibuka."],
      ["Batch 17.\nFull, batch 20 masih dibuka."], // judul + "Full," tanpa perfek: sengaja tidak ditambahkan ke TITLE_CLOSE_WORDS (P5)
    ]));
  });
  it("'full' dinilai KETAT (E): bentuk perfek pun tidak meloloskan ekor kata lain ('sudah full minggu ini', 'sudah full booked') ⇒ ditahan", () => {
    tahan(semua([
      ["Batch 17 sudah full minggu ini, batch 20 masih dibuka."],
      ["Batch 17 telah full hari ini, batch 20 masih dibuka."],
      ["Batch 17 sudah full booked, batch 20 masih dibuka."],
    ]));
  });
  it("'full' + kualifikasi lampau yang dikenal ('kemarin', 'sejak kemarin', 'tadi malam') tetap terkirim", () => {
    kirim(semua([
      ["Batch 17 sudah full kemarin, batch 20 masih dibuka."],
      ["Batch 17 sudah full sejak kemarin, batch 20 masih dibuka."],
      ["Batch 17 sudah full tadi malam, batch 20 masih dibuka."],
    ]));
  });
});

// ───────────────────────────── TE: sisipan subjek ─────────────────────────────
describe("@tahap-4 P110-2: sisipan subjek antara kode dan kata penutupan (B) — kalimat benar terkirim", () => {
  it("'pendaftarannya', 'registrasinya', 'kuotanya', 'kursinya', 'slotnya', 'seatnya' (± 'nya') + ditutup/penuh/tutup, kata perfek, kualifikasi lampau, koma, kurung, urutan terbalik, judul + subjek", () => {
    kirim(semua([
      ["Batch 17 pendaftarannya sudah ditutup, batch 20 masih dibuka."],
      ["Batch 17 pendaftaran sudah ditutup, batch 20 masih dibuka."],
      ["Batch 17 registrasinya sudah ditutup, batch 20 masih dibuka."],
      ["Batch 17 kuotanya sudah ditutup, batch 20 masih dibuka."],
      ["Batch 17 kuota sudah ditutup, batch 20 masih dibuka."],
      ["Batch 17 kursinya sudah ditutup, batch 20 masih dibuka."],
      ["Batch 17 slotnya sudah ditutup, batch 20 masih dibuka."],
      ["Batch 17 seatnya sudah ditutup, batch 20 masih dibuka."],
      ["Batch 17 pendaftarannya sudah penuh, batch 20 masih dibuka."],
      ["Batch 17 kuotanya penuh, batch 20 masih dibuka."],
      ["Batch 17 pendaftarannya ditutup, batch 20 masih dibuka."],
      ["Batch 17 pendaftarannya tutup, batch 20 masih dibuka."],
      ["Batch 17 pendaftarannya telah ditutup, batch 20 masih dibuka."],
      ["Batch 17 pendaftarannya sudah ditutup kemarin, batch 20 masih dibuka."],
      ["Batch 17, pendaftarannya sudah ditutup, batch 20 masih dibuka."],
      ["Batch 17 (pendaftarannya sudah ditutup), batch 20 masih dibuka."],
      ["Batch 20 masih dibuka, batch 17 pendaftarannya sudah ditutup."],
      ["Batch 17.\nPendaftarannya sudah ditutup, batch 20 masih dibuka."],
      ["Batch 17. Pendaftarannya sudah ditutup, batch 20 masih dibuka."],
      ["Batch 17.\nKuotanya penuh, batch 20 masih dibuka."],
      ["Batch 20 dan 17 pendaftarannya sudah ditutup, tetapi batch 21 masih dibuka.", ["20", "17"]],
    ]));
  });
  it("keenam kata subjek (dengan dan tanpa 'nya') × {sudah ditutup, telah ditutup, penuh, tutup} terkirim", () => {
    const subjek = ["pendaftaran", "registrasi", "kuota", "kursi", "slot", "seat"].flatMap((w) => [w, `${w}nya`]);
    const penutup = ["sudah ditutup", "telah ditutup", "penuh", "tutup", "ditutup"];
    const rows: Kasus[] = subjek.flatMap((w) => penutup.map((p): Kasus => [`Batch 17 ${w} ${p}, batch 20 masih dibuka.`]));
    expect(rows).toHaveLength(60);
    kirim(rows);
  });
});

describe("@tahap-4 P110-2: sisipan subjek yang TETAP ditahan", () => {
  it("kontrol: pernyataan buka/rencana/penyangkal/'hampir', kata sisipan di luar enam kata subjek, relatif 'yang', dan sebutan lain tanpa penanda tutup", () => {
    tahan(semua([
      ["Batch 17 pendaftarannya masih dibuka."],
      ["Batch 17 pendaftarannya sudah dibuka."],
      ["Batch 17 pendaftarannya belum ditutup."],
      ["Batch 17 pendaftarannya belum ditutup, masih bisa daftar."],
      ["Batch 17 pendaftarannya akan ditutup besok, masih bisa daftar."],
      ["Batch 17 pendaftarannya segera ditutup, masih bisa daftar."],
      ["Batch 17 pendaftarannya tidak ditutup, masih bisa daftar."],
      ["Batch 17 pendaftarannya ditutup besok, masih bisa daftar."],
      ["Batch 17 pendaftarannya tutup malam ini, jadi masih bisa daftar."],
      ["Batch 17 pendaftarannya sudah ditutup besok, masih bisa daftar."],
      ["Batch 17 pendaftarannya ditutup 2 hari lagi, masih bisa daftar."],
      ["Batch 17 pendaftarannya hampir penuh, masih bisa daftar."],
      ["Batch 17 yang pendaftarannya sudah ditutup, batch 20 masih dibuka."], // "yang" di luar daftar: sengaja belum dikenali (§10.4)
      ["Batch 17 pesertanya sudah penuh, batch 20 masih dibuka."], // "pesertanya" di luar enam kata subjek (P3)
      ["Batch 17 pendaftarannya sudah ditutup, tetapi batch 17 masih dibuka."],
      ["Batch 17.\nPendaftarannya ditutup besok, masih dibuka."],
      ["Batch 17.\nPendaftarannya masih dibuka."],
      ["Batch 20 pendaftarannya sudah ditutup. Batch 17 masih dibuka."],
    ]));
  });
});

// ───────────────────────────── TG/TH: angka hari tanggal ─────────────────────────────
describe("@tahap-4 P110-2: angka hari pada tanggal bukan kode batch (C) — kalimat benar terkirim", () => {
  it("'Batch 20, 17 Januari 2027, masih dibuka.' dan variasinya (huruf besar/kecil, singkatan bulan, spasi di sekitar koma, tanpa tahun, bulan lain, dua tanggal)", () => {
    kirim(semua([
      ["Batch 20, 17 Januari 2027 masih dibuka."],
      ["batch 20, 17 januari 2027, masih dibuka."],
      ["BATCH 20, 17 JANUARI 2027, MASIH DIBUKA."],
      ["Batch 20, 17 Jan 2027, masih dibuka."],
      ["Batch 20,17 Januari 2027, masih dibuka."],
      ["Batch 20 , 17 Januari 2027, masih dibuka."],
      ["Batch 20, 17 Januari, masih dibuka."], // P2: tanpa tahun pun tanggal
      ["Batch 20, 17 Mei 2027, masih dibuka."],
      ["Batch 20, 17 Des 2026, masih dibuka."],
      ["Batch 20, 17 Maret, masih dibuka."],
      ["Batch 20, 17 Juni, 17 Juli masih dibuka."],
      ["Batch 20, 7 Januari 2027, masih dibuka.", ["7"]],
      ["Batch 17, 20 Januari 2027, masih dibuka.", ["20"]],
      ["Batch 21, 17 Januari 2027, masih dibuka.", ["17", "20"]],
    ]));
  });
});

describe("@tahap-4 P110-2: tanggal-mirip-kode yang TETAP ditahan", () => {
  it("kontrol: angka tepat sesudah label, pemisah selain koma, rentang/numerik, bukan nama bulan, hari tidak sah, kode disebut lagi, dan kalimat berikutnya yang menaut judul", () => {
    tahan(semua([
      ["Batch 20, 17, masih dibuka."],
      ["Batch 17 Januari 2027 masih dibuka."], // 17 tepat sesudah label = KODE (batch 17 bulan Januari)
      ["Batch 17 Januari masih dibuka."],
      ["Batch 17, 20 Januari 2027, masih dibuka."], // kode 17 tepat sesudah label; "20 Januari" tanggal
      ["Batch 20 dan 17 Januari 2027 masih dibuka."], // hanya KOMA yang membuat butir terakhir tanggal
      ["Batch 20, dan 17 Januari 2027 masih dibuka."],
      ["Batch 20 & 17 Januari 2027 masih dibuka."],
      ["Batch 20/17 Januari 2027 masih dibuka."],
      ["Batch 20 atau 17 Januari 2027 masih dibuka."],
      ["Batch 20, ke-17 Januari 2027 masih dibuka."],
      ["Batch 20, 17/01/2027 masih dibuka."], // tanggal numerik ditunda (P6)
      ["Batch 20, 17-19 Januari 2027, masih dibuka."], // rentang ditunda (P6)
      ["Batch 20, 17 sampai 19 Januari 2027, masih dibuka."],
      ["Batch 20, 17 Januarixyz masih dibuka."], // bukan nama bulan utuh
      ["Batch 20, 17 masuk, masih dibuka."],
      ["Batch 20, 17 mari daftar, masih dibuka."],
      ["Batch 20, 17 Januari 2027, masih dibuka. Batch 17 masih dibuka."],
      ["Batch 20, 17 Januari 2027, dan batch 17 masih dibuka."],
      ["Batch 20, 17 Januari 2027, batch 17 masih dibuka."],
      ["Batch 17.\nBatch 20, 17 Januari 2027, masih dibuka."], // judul "Batch 17." tidak boleh "dicuri" kalimat yang hanya memuat angka hari (D; M4)
      ["Batch 20, 17 Januari 2027, masih dibuka. Batch 17.\nPendaftarannya masih dibuka."],
      ["Batch 20, 32 Januari 2027, masih dibuka.", ["32"]], // 32 bukan hari sah ⇒ tetap kode
      ["Batch 20, 17 Januari 2027, masih dibuka.", ["20"]], // kode 20 disebut tepat sesudah label
    ]));
  });
});

// ───────────────────────────── TI: baseline ─────────────────────────────
describe("@tahap-4 P110-2: kontrol baseline — dua kalimat dan urutan terbalik tidak berubah", () => {
  it("kalimat terpisah dan 'tetapi' terkirim seperti sebelumnya; kalimat lain tidak menutupi kalimat yang menyebut kode itu masih buka", () => {
    kirim(semua([
      ["Batch 17 sudah ditutup, tetapi batch 20 masih dibuka."],
      ["Batch 17 sudah full. Batch 20 masih dibuka."],
      ["Batch 20 masih dibuka. Batch 17 sudah full."],
    ]));
    tahan(semua([
      ["Batch 17 sudah full, tetapi batch 17 masih dibuka."],
      ["Batch 17 sudah full. Batch 17 masih dibuka."],
      ["Batch 20 sudah full, batch 17 masih dibuka."],
      ["Batch 20 sudah full. Batch 17 masih dibuka."],
    ]));
  });
});

// ───────────────────────────── Residu terkirim yang diterima (dikunci) ─────────────────────────────
describe("@tahap-4 P110-2: residu TERKIRIM yang DITERIMA dan dikunci (ADR-0044 §10.4) — bila kelak berubah, ubah tes bersama dokumennya (jangan hapus)", () => {
  it.each([
    ["residu BARU: celah lama (4) 'tutup, tapi masih bisa daftar' dengan sisipan subjek terkirim seperti tanpa sisipan", "Batch 17 pendaftarannya tutup, tapi masih bisa daftar."],
    ["residu BARU: 'sebelum ... sudah full' sama dengan celah perfek lama 'sudah ditutup' (kata penutupan 'full' mengikuti 'sudah ditutup')", "Silakan daftar sebelum batch 17 sudah full."],
    ["residu BARU: celah (4) 'penuh/sudah ditutup, masih bisa daftar' berlaku juga untuk 'full' (klausa sesudah koma dinilai terpisah; 'full' tidak lebih longgar daripada 'penuh')", "Batch 17 sudah full, masih bisa daftar."],
    ["residu BARU: celah (4) 'tutup, pendaftaran masih dibuka' berlaku juga untuk 'full'", "Batch 17 full, pendaftaran masih dibuka."],
  ] as [string, string][])("%s ⇒ terkirim", (_label, text) => {
    expect(held(text), text).toEqual([]);
  });
  it.each([
    ["residu LAMA (tidak berubah): celah (4) tanpa sisipan", "Batch 17 tutup, tapi masih bisa daftar."],
    ["residu LAMA (tidak berubah): celah perfek 'sebelum ... sudah ditutup'", "Silakan daftar sebelum batch 17 sudah ditutup."],
    ["residu LAMA (tidak berubah): 'penuh, masih bisa daftar' (padanan 'full')", "Batch 17 penuh, masih bisa daftar."],
    ["residu LAMA (tidak berubah): 'sudah ditutup, masih bisa daftar' (padanan 'sudah full')", "Batch 17 sudah ditutup, masih bisa daftar."],
    ["residu LAMA (tidak berubah): 'tutup, pendaftaran masih dibuka'", "Batch 17 tutup, pendaftaran masih dibuka."],
  ] as [string, string][])("%s ⇒ terkirim", (_label, text) => {
    expect(held(text), text).toEqual([]);
  });
});

// ───────────────────────────── Sifat (acak berbiji) ─────────────────────────────
/** Kata acak yang pasti TIDAK ada di daftar apa pun (suku kata dari himpunan kecil; tidak ada kata subjek/santun, penghubung, atau petunjuk waktu yang dapat terbentuk). Deterministik. Salinan helper P110-1. */
function unknownWords(seed: number, n: number): string[] {
  let x = seed;
  const rnd = (m: number) => { x = (x * 1_103_515_245 + 12_345) & 0x7fffffff; return x % m; };
  const syl = ["ba", "ko", "ri", "lu", "ta", "ne", "mu", "sa", "bi", "ro", "ma", "ki"];
  return Array.from({ length: n }, () => Array.from({ length: 2 + rnd(3) }, () => syl[rnd(syl.length)]).join(""));
}

describe("@tahap-4 P110-2: sifat — kata acak yang tidak dikenal di antara kode dan penanda TIDAK pernah meloloskan kalimat (default menahan)", () => {
  it("400 variasi (5 bentuk × 80 kata acak berbiji 20261230): tetap ditahan", () => {
    const ws = unknownWords(20261230, 80);
    expect(new Set(ws).size).toBeGreaterThan(40);
    const bentuk: ((w: string) => string)[] = [
      (w) => `Batch 17 ${w} sudah ditutup, batch 20 masih dibuka.`,
      (w) => `Batch 17 pendaftarannya ${w} penuh, batch 20 masih dibuka.`,
      (w) => `Batch 17 ${w} full, batch 20 masih dibuka.`,
      (w) => `Batch 17 sudah full ${w}, batch 20 masih dibuka.`,
      (w) => `Batch 20, 17 ${w} 2027, masih dibuka.`,
    ];
    let n = 0;
    for (const b of bentuk) for (const w of ws) {
      const t = b(w);
      expect(held(t), t).toEqual(["17"]);
      n++;
    }
    expect(n).toBe(400);
  });
});

// ───────────────────────────── Penjaga TANGGAL (F) ─────────────────────────────
const CFG: AgentConfigV1 = { ...defaultConfig(), emoji: { mode: "terbatas", diizinkan: ["😊", "🙏"] }, batasGaya: { maksKalimat: 3, maksKataPerKalimat: 40, maksPertanyaan: 2 } };
const row = (o: Partial<GuardRow> = {}): GuardRow => ({ priceText: "Rp1.999.000", dpText: null, registrationUrl: "https://contoh.invalid/daftar-kpk", trainingDates: "17 Januari 2027", cutoffAt: new Date("2026-12-13T16:59:00Z"), kota: "Bandung", method: "Tatap muka", ...o });
const scopeOf = (rows: GuardRow[] = [row()]): GuardScope => ({ rows, valuesAllowed: true });
const SALAH_TANGGAL = { ok: false, rule: "tanggal_tidak_sesuai" } as const;

describe("@tahap-4 P110-2: penjaga tanggal tidak membaca kode batch sebagai hari (F) — tanggalnya sendiri TETAP divalidasi", () => {
  it("reproduksi: 'Batch 20, 17 Januari 2027, masih dibuka.' pada jadwal yang memuat 17 Januari 2027 ⇒ lolos penjaga tanggal (dahulu 'tanggal_tidak_sesuai': '20, 17 Januari' dibaca dua hari)", () => {
    const t = "Batch 20, 17 Januari 2027, masih dibuka.";
    expect(checkFacts(t, scopeOf())).toEqual({ ok: true });
    expect(guardAnswer(t, CFG, scopeOf())).toEqual({ ok: true });
    expect(checkFacts(t, scopeOf([row(), row({ trainingDates: "20-22 Jan 2099" })])), "dua baris: kalimat cocok dengan satu baris").toEqual({ ok: true });
  });
  it("kontrol: tanggal yang SALAH tetap ditahan; daftar hari, 'dan/&', rentang, dan awalan bukan batch tidak berubah", () => {
    expect(checkFacts("Batch 20, 18 Januari 2027, masih dibuka.", scopeOf())).toEqual(SALAH_TANGGAL);
    expect(checkFacts("Batch 20, 17 Februari 2027, masih dibuka.", scopeOf())).toEqual(SALAH_TANGGAL);
    expect(checkFacts("Batch 20, 21, 22 Januari 2027 masih dibuka.", scopeOf())).toEqual(SALAH_TANGGAL);
    expect(checkFacts("Batch 20 dan 17 Januari 2027 masih dibuka.", scopeOf())).toEqual(SALAH_TANGGAL);
    expect(checkFacts("Batch 20 & 17 Januari 2027 masih dibuka.", scopeOf())).toEqual(SALAH_TANGGAL);
    expect(checkFacts("Pelatihan 20, 17 Januari 2027.", scopeOf())).toEqual(SALAH_TANGGAL);
    expect(checkFacts("Batch 20, 17 Januari 2027, masih dibuka.", scopeOf([row({ trainingDates: "18 Januari 2027" })]))).toEqual(SALAH_TANGGAL);
    expect(checkFacts("Batch 20, 17 Januari 2027, masih dibuka.", scopeOf([row({ trainingDates: "20-22 Jan 2099" })]))).toEqual(SALAH_TANGGAL);
  });
  it("kontrol: jadwal yang memuat KEDUA tanggal tetap lolos seperti sebelumnya (bukan hasil perubahan)", () => {
    expect(checkFacts("Batch 20, 17 Januari 2027, masih dibuka.", scopeOf([row({ trainingDates: "17-20 Januari 2027" })]))).toEqual({ ok: true });
  });
  it("fungsi murni `withoutBatchCodeBeforeDate`: hanya '<label> <kode>,' yang LANGSUNG disusul '<hari> <bulan>' dilepas", () => {
    expect(FT.withoutBatchCodeBeforeDate("Batch no. 20, 17 Januari 2027")).toBe(" 17 Januari 2027");
    expect(FT.withoutBatchCodeBeforeDate("Batch 20, 17 Januari 2027, masih dibuka.")).toBe(" 17 Januari 2027, masih dibuka.");
    for (const t of ["Batch 20, 21, 22 Januari", "Batch 20 dan 17 Januari", "Batch 20, 17-19 Januari", "Batch 20, 17", "Pelatihan 20, 17 Januari", "Batch 17 Januari 2027", "Batch 20, 17/01/2027"]) {
      expect(FT.withoutBatchCodeBeforeDate(t), t).toBe(t);
    }
  });
  it("`datesIn` (dipakai penjaga fabrikasi set uji) TIDAK berubah: tetap membaca '20, 17 Januari' sebagai dua hari", () => {
    expect([...FT.datesIn("Batch 20, 17 Januari 2027")].sort()).toEqual(["17|jan", "17|jan|2027", "20|jan", "20|jan|2027"]);
  });
});

// ───────────────────────────── Ketahanan pola ─────────────────────────────
describe("@tahap-4 P110-2: ketahanan pola baru (tanpa backtracking berlebihan, teks ≤ 4096 karakter)", () => {
  // Tujuan: mendeteksi backtracking EKSPONENSIAL (puluhan detik), bukan mengukur kecepatan; ambang 5000 ms longgar agar tidak rapuh pada mesin CI yang lambat.
  const timed = (s: string, codes: readonly string[]) => { const t0 = performance.now(); const r = FT.openClaimBatchMentions(s.slice(0, 4000) + " masih dibuka.", codes); return { r, ms: performance.now() - t0 }; };
  it("daftar tanggal panjang, sisipan subjek berulang, kata perfek berulang, dan label berulang selesai cepat", () => {
    const cases: [string, readonly string[]][] = [
      ["Batch 20" + ", 17 Januari".repeat(300), ["17"]],
      ["Batch 17 " + "pendaftarannya ".repeat(250) + "ditutup, ", ["17"]],
      ["Batch 17 " + "sudah ".repeat(500) + "full.", ["17"]],
      ["Batch 17 " + "full ".repeat(700), ["17"]],
      ["Batch 20" + ", 17".repeat(900), ["17"]],
      ["Batch 20" + ", 17 Mei 2027".repeat(300) + " dan batch 17", ["17"]],
    ];
    for (const [s, codes] of cases) {
      const { ms } = timed(s, codes);
      expect(ms, `${s.slice(0, 30)}… ${ms.toFixed(0)} ms`).toBeLessThan(5000);
    }
  });
  it("`withoutBatchCodeBeforeDate` pada label berulang selesai cepat", () => {
    for (const s of ["Batch ".repeat(600) + "20, 17 Januari", "Batch 20, ".repeat(400) + "17 Januari", "Batch " + "1".repeat(3000) + ", 17 Januari"]) {
      const t0 = performance.now();
      FT.withoutBatchCodeBeforeDate(s.slice(0, 4000));
      const ms = performance.now() - t0;
      expect(ms, `${s.slice(0, 30)}… ${ms.toFixed(0)} ms`).toBeLessThan(5000);
    }
  });
});

// ═════════════════════════════ Putaran 2 (tinjauan RA-1…RA-4) ═════════════════════════════
// Tinjauan independen atas putaran 1 menemukan dua kelas celah BARU (kalimat batch TUTUP yang dinyatakan masih dibuka ikut terkirim padahal ditahan di `main`) dan satu kelas pelonggaran tanggal yang terlalu lebar:
//  • RA-1: "Batch 17, 17 Januari 2027, masih dibuka." — angka hari tanggal SAMA dengan kode yang disebut tepat sesudah label; seluruh kecocokan dibuang sehingga sebutan kode ikut hilang (dua arah: kode tutup dan `disebut`).
//  • RA-2: "Batch 17 - Full Day" / "(Full Online)" / "- Full Booked" / "- Online Full" / "- hampir full" — tambahan "full" pada kata penutupan membuat sufiks judul itu tidak lagi dibaca judul.
//  • RA-3: "Periode 15, 17 Januari 2027." / "Kelas 16, 17 Januari 2027." — label "periode"/"kelas" ikut melepas angka sebelum tanggal pada penjaga tanggal; angka itu hampir pasti HARI.
// Semua tes di bawah GAGAL pada putaran 1 (diuji terhadap kode sebelum perbaikan) dan lulus sesudahnya; kontrol (tiga kalimat pemilik terkirim, dua belas tetap ditahan) tidak berubah.

describe("@tahap-4 P110-2 putaran 2 (RA-1): angka hari tanggal = kode yang disebut tepat sesudah label tetap dibaca sebutan kode — arah kode TUTUP", () => {
  it("'Batch 17, 17 Januari 2027, masih dibuka.' ditahan (batch 17 tutup): label, pembungkus, daftar, awalan, bulan, dan tahun beragam", () => {
    tahan(semua([
      ["Batch 17, 17 Januari 2027, masih dibuka."],
      ["Batch 17, 17 Januari masih dibuka."],
      ["Batch 17, 17 Jan 2027 masih bisa daftar."],
      ["batch 17, 17 januari 2027, masih dibuka."],
      ["Batch 17,17 Januari 2027, masih dibuka."],
      ["Batch 17 , 17 Januari 2027, masih dibuka."],
      ["Gelombang 17, 17 Januari 2027, masih dibuka."],
      ["Angkatan 17, 17 Januari 2027, masih dibuka."],
      ["Kloter 17, 17 Januari 2027, masih dibuka."],
      ["Batch (17), 17 Januari 2027, masih dibuka."],
      ["Batch #17, 17 Januari 2027, masih dibuka."],
      ["Batch no. 17, 17 Januari 2027, masih dibuka."],
      ["Batch nomor 17, 17 Januari 2027, masih dibuka."],
      ["*Batch 17*, 17 Januari 2027, masih dibuka."],
      ["Batch 17, (17) Januari 2027, masih dibuka."],
      ["Batch 17, 17 Januari 2027 (tutup), masih dibuka."],
      ["Batch 17 dan 20, 17 Januari 2027, masih dibuka."],
      ["Batch 20 dan 17, 17 Januari 2027, masih dibuka."],
      ["Batch 17 dan 20, 17 Januari 2027, masih dibuka.", ["17", "20"]],
      ["Batch 3, 17, 17 Januari 2027, masih dibuka."],
      ["Batch 17, 20, 17 Januari 2027, masih dibuka."],
      ["Mohon maaf, batch 17, 17 Januari 2027, masih dibuka."],
      ["Pendaftaran Batch 17, 17 Januari 2027, masih dibuka."],
      ["Pendaftaran masih dibuka untuk Batch 17, 17 Januari 2027."],
      ["Silakan daftar Batch 17, 17 Januari 2027."],
      ["Batch 17, 17 Januari 2027, masih dibuka. Batch 20 juga masih dibuka."],
      ["Batch 7, 7 Januari 2027, masih dibuka.", ["7"]],
      ["Batch 31, 31 Januari 2027, masih dibuka.", ["31"]],
      ["Batch 3, 3 Mei, masih dibuka.", ["3"]],
      ["Batch 20, 20 Desember 2026, masih dibuka.", ["20"]],
    ]));
  });
  it("kode yang dinilai kebetulan hari: kode kedua pada daftar kode yang sama tetap dibaca (kode 20 pada 'Batch 17 dan 20, 20 Januari …')", () => {
    expect(held("Batch 17 dan 20, 20 Januari 2027, masih dibuka.", ["20"])).toEqual(["20"]);
    expect(held("Batch 17 dan 20, 20 Januari 2027, masih dibuka.", ["17", "20"])).toEqual(["17", "20"]);
  });
  it("kontrol: hari BUKAN kode tetap bukan sebutan kode (tiga kalimat pemilik tetap terkirim; hari lain tetap ditahan karena tanggalnya sendiri bukan urusan penjaga batch)", () => {
    kirim(semua([
      ["Batch 20, 17 Januari 2027, masih dibuka."],
      ["Batch 17 sudah full, batch 20, 17 Januari 2027, masih dibuka."], // batch 17 ditandai tutup; "17" pada tanggal bukan sebutan kode
      ["Batch 17 pendaftarannya sudah ditutup, batch 20, 17 Januari 2027, masih dibuka."],
      ["Batch 3, 17 Januari 2027, masih dibuka.", ["17"]],
    ]));
    tahan(semua([
      ["Batch 17, 18 Januari 2027, masih dibuka."],
      ["Batch 17 masih dibuka, 17 Januari 2027."],
      ["Batch 17, 17 Januari 2027, masih dibuka. Batch 17 juga."],
    ]));
  });
  it("penautan judul: 'Batch 17.' tetap menaut ke kalimat yang HANYA memuat hari tanggal, tetapi tidak ke kalimat yang menyebut kode itu lagi", () => {
    tahan(semua([
      ["Batch 17.\nBatch 20, 17 Januari 2027, masih dibuka."], // kalimat berikutnya hanya hari tanggal: judul menaut (aman, eskalasi)
      ["Batch 17.\nBatch 17, 17 Januari 2027, masih dibuka."], // kalimat berikutnya menyebut kode itu sendiri tanpa penanda tutup: ditahan oleh kalimat itu sendiri
    ]));
  });
});

describe("@tahap-4 P110-2 putaran 2 (RA-1): arah `disebut` (kode yang BOLEH ditawarkan, diperiksa ulang di titik komit) — sebutan kode tidak boleh hilang", () => {
  it("'Batch 20, 20 Januari 2027, masih dibuka.' mengembalikan ['20'] (dahulu [] sehingga pemeriksaan ulang di titik komit tidak memeriksa batch 20)", () => {
    expect(held("Batch 20, 20 Januari 2027, masih dibuka.", ["20"])).toEqual(["20"]);
    expect(held("Batch 20, 20 Januari 2027, masih dibuka.", ["B-1", "20"])).toEqual(["20"]);
    expect(held("Gelombang 20, 20 Januari 2027, masih dibuka.", ["20"])).toEqual(["20"]);
    expect(held("Batch (20), 20 Januari 2027, masih dibuka.", ["20"])).toEqual(["20"]);
    expect(held("Pendaftaran masih dibuka untuk Batch 20, 20 Januari 2027.", ["20"])).toEqual(["20"]);
    expect(held("Batch 17 dan 20, 20 Januari 2027, masih dibuka.", ["B-1", "20"])).toEqual(["20"]);
  });
  it("kontrol: kode lain pada kalimat yang sama tidak ikut terbawa, dan hari yang bukan kode tetap tidak dibawa", () => {
    expect(held("Batch 20, 17 Januari 2027, masih dibuka.", ["B-1", "20"])).toEqual(["20"]); // kode 20 disebut tepat sesudah label
    expect(held("Batch 20, 17 Januari 2027, masih dibuka.", ["B-1", "17"])).toEqual([]); // 17 hanya hari tanggal
    expect(held("Batch 20, 17 Januari 2027, masih dibuka.", ["17", "20"])).toEqual(["20"]);
  });
});

describe("@tahap-4 P110-2 putaran 2 (RA-2): sufiks judul yang memuat 'full' tetapi bukan 'full' saja tetap membuat judul menaut (default menahan)", () => {
  const SUFIKS_TAHAN = [" - Full Day", " (Full Day)", " - Full Online", " (Full Online)", " - Full Booked", " - Online Full", " - Full House", " (Full 2 hari)", " - hampir full", " (hampir full)", " - FULL DAY", " – Full Day", " — Full Online", " (full online)"];
  const BUKA = ["Pendaftaran masih dibuka.", "Masih bisa daftar ya kak.", "Silakan daftar."];
  it("kode TUTUP: judul + kalimat berpernyataan buka ditahan (kalimat terpisah baris maupun '. ')", () => {
    const rows: Kasus[] = SUFIKS_TAHAN.flatMap((s) => BUKA.flatMap((b): Kasus[] => [[`Batch 17${s}\n${b}`], [`Batch 17${s}. ${b}`]]));
    expect(rows).toHaveLength(SUFIKS_TAHAN.length * BUKA.length * 2);
    tahan(rows);
  });
  it("contoh dari peninjau (persis), termasuk kalimat buka yang berekor sapaan", () => {
    tahan(semua([
      ["Batch 17 - Full Day\nPendaftaran masih dibuka."],
      ["Batch 17 (Full Online). Masih bisa daftar ya kak."],
      ["Batch 17 - Full Booked\nMasih bisa daftar."],
    ]));
  });
  it("arah `disebut`: judul batch 20 bersufiks yang sama + kalimat buka mengembalikan ['20'] (dahulu [] ⇒ titik komit tidak memeriksa batch 20)", () => {
    for (const s of SUFIKS_TAHAN) for (const b of BUKA) {
      for (const t of [`Batch 20${s}\n${b}`, `Batch 20${s}. ${b}`]) expect(held(t, ["B-1", "20"]), t).toEqual(["20"]);
    }
  });
  it("kontrol: 'full' yang BERDIRI SENDIRI sebagai seluruh sufiks tetap penutupan (paritas dengan 'penuh'); judul 'penuh' dan kata penutup lain tidak berubah", () => {
    kirim(semua([
      ["Batch 17 - Full\nBatch 20 masih dibuka."],
      ["Batch 17 - full. Batch 20 masih dibuka."],
      ["Batch 17 (full)\nBatch 20 masih dibuka."],
      ["Batch 17 (FULL)\nBatch 20 masih dibuka."],
      ["Batch 17 – Full\nBatch 20 masih dibuka."],
      ["Batch 17 - Penuh\nBatch 20 masih dibuka."],
      ["Batch 17 (Ditutup)\nBatch 20 masih dibuka."],
    ]));
    expect(held("Batch 20 - Full\nBatch 17 masih dibuka.", ["17"])).toEqual(["17"]);
  });
  it("kontrol: judul tanpa kata penutupan tetap menaut seperti di `main`", () => {
    tahan(semua([
      ["Batch 17 - Bandung\nMasih bisa daftar."],
      ["Batch 17 (Hybrid)\nMasih bisa daftar."],
      ["Batch 17 (CONTOH)\nMasih bisa daftar."],
    ]));
  });
});

describe("@tahap-4 P110-2 putaran 2 (RA-3): penjaga tanggal hanya melepas angka di depan tanggal untuk label batch|gelombang|angkatan|kloter", () => {
  it("reproduksi: 'Periode 15, 17 Januari 2027.' dan 'Kelas 16, 17 Januari 2027.' (jadwal tunggal 17 Januari 2027) ⇒ tanggal_tidak_sesuai (15 dan 16 adalah HARI yang tidak ada di jadwal)", () => {
    for (const t of ["Periode 15, 17 Januari 2027.", "Kelas 16, 17 Januari 2027.", "Pelatihan periode 15, 17 Januari 2027.", "Periode 18, 17 Januari 2027.", "Kelas 5, 17 Januari 2027."]) {
      expect(checkFacts(t, scopeOf()), t).toEqual(SALAH_TANGGAL);
      expect(guardAnswer(t, CFG, scopeOf()), t).toEqual(SALAH_TANGGAL);
    }
  });
  it("fungsi murni: 'periode' dan 'kelas' tidak dilepas; 'batch', 'gelombang', 'angkatan', 'kloter' (± nomor/no./#) tetap dilepas", () => {
    for (const t of ["Periode 15, 17 Januari 2027", "Kelas 16, 17 Januari 2027", "Pelatihan periode 15, 17 Januari 2027", "KELAS 16, 17 Januari 2027"]) expect(FT.withoutBatchCodeBeforeDate(t), t).toBe(t);
    for (const l of ["Batch", "batch", "Gelombang", "Angkatan", "Kloter", "BATCH", "Batch no.", "Batch nomor", "Batch #"]) {
      expect(FT.withoutBatchCodeBeforeDate(`${l} 20, 17 Januari 2027`), l).toBe(" 17 Januari 2027");
    }
  });
  it("kontrol: tiga kalimat pemilik tetap lolos penjaga tanggal; tanggal yang salah tetap ditahan untuk keempat label", () => {
    expect(checkFacts("Batch 20, 17 Januari 2027, masih dibuka.", scopeOf())).toEqual({ ok: true });
    expect(checkFacts("Gelombang 2, 17 Januari 2027.", scopeOf())).toEqual({ ok: true });
    expect(checkFacts("Angkatan 15, 17 Januari 2027.", scopeOf())).toEqual({ ok: true }); // BATAS JUJUR di bawah
    for (const l of ["Batch", "Gelombang", "Angkatan", "Kloter"]) expect(checkFacts(`${l} 20, 18 Januari 2027.`, scopeOf()), l).toEqual(SALAH_TANGGAL);
  });
  it("BATAS JUJUR (dikunci): pada label batch|gelombang|angkatan|kloter, angka N sebelum '<hari> <bulan>' yang SEBENARNYA hari ('Batch 16, 17 Januari 2027' = 16 dan 17 Januari) tidak divalidasi; tanggal sesudah koma tetap divalidasi", () => {
    expect(checkFacts("Batch 16, 17 Januari 2027.", scopeOf())).toEqual({ ok: true });
    expect(checkFacts("Batch 16, 18 Januari 2027.", scopeOf())).toEqual(SALAH_TANGGAL);
  });
});
