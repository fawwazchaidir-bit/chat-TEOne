/**
 * @tahap-6 PR B1 (ADR-0046, ADR-0047; D-58, D-59, D-61) — unit MURNI (tanpa DB, tanpa jaringan) untuk pengaturan follow-up dan registri izin follow-up:
 *  (a) `validateSettingsPatch` (settings.ts): semua batas, penggabungan patch parsial, frasa opt-out ternormalisasi/unik, patch kosong, kunci tak dikenal dan `timezone` ditolak, semua masalah dilaporkan sekaligus,
 *      masukan tidak dimutasi; batas yang sama dengan CHECK `follow_up_settings_*` di migrasi 0024 (dibaca statis dari berkas SQL);
 *  (b) registri izin: `followup.manage` ({channelScoped:false, available:true}) dan `followup.control` ({channelScoped:true, available:true}) ada, kunci unik, 45 kunci lama utuh (registri hanya bertambah),
 *      `ACTION_PERMISSION.followup === "followup.control"` dan pemetaan lama tidak berubah; perilaku mesin izin untuk kedua kunci baru.
 *
 * STATUS: DIRANCANG sebagai bukti simulasi (fungsi murni); hasil eksekusi dicatat di PR/laporan Tahap 6 (belum dijalankan oleh penulis tes ini). Data SINTETIS; tanpa data pelanggan dan tanpa nomor telepon.
 * Perilaku dengan database nyata (izin per channel, pengalihan tim, gerbang flag, audit): tests/integration/tahap6-followup-layanan.test.ts.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ACTION_PERMISSION } from "@/modules/conversations-messages/access";
import { DEFAULT_SETTINGS, SEND_END_MARGIN_MIN } from "@/modules/follow-up/constants";
import { SETTINGS_LIMITS, validateSettingsPatch, type FollowUpSettings } from "@/modules/follow-up/settings";
import { PermissionSet } from "@/modules/roles-permissions/engine";
import { PERMISSIONS, PERMISSION_META } from "@/modules/roles-permissions/registry";

const root = path.resolve(import.meta.dirname, "../..");
const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const g = (permission: string, scopeAll: boolean, channelIds: string[] = []) => ({ permission, scopeAll, channelIds });

/**
 * Pengaturan berlaku sebagai titik awal patch. FIXTURE MANDIRI: sengaja BUKAN `DEFAULT_SETTINGS` (tiga frasa, seperti bawaan lama D-61) supaya uji validator tidak ikut berubah bila daftar bawaan berubah.
 * Daftar bawaan yang SEBENARNYA (11 frasa sejak P108-3) dijaga oleh tes `DEFAULT_SETTINGS = …` di bawah, tes skema/migrasi di bagian yang sama, dan tests/unit/tahap6-followup-optout-units.test.ts.
 */
const current = (): FollowUpSettings => ({
  sendStartMinute: 480, sendEndMinute: 1290, fu1OffsetMinutes: 120, optOutPhrases: ["stop", "berhenti", "jangan kirim lagi"], timezone: "Asia/Jakarta",
});
/** Hasil validasi → daftar masalah (kosong bila sah), supaya pesan kegagalan asersi menunjukkan masalah yang dilaporkan. */
const problemsOf = (patch: unknown, cur: FollowUpSettings = current()): string[] => {
  const r = validateSettingsPatch(patch as Parameters<typeof validateSettingsPatch>[0], cur);
  return r.ok ? [] : r.problems;
};
const mergedOf = (patch: unknown, cur: FollowUpSettings = current()): FollowUpSettings => {
  const r = validateSettingsPatch(patch as Parameters<typeof validateSettingsPatch>[0], cur);
  if (!r.ok) throw new Error(`patch seharusnya sah, tetapi ditolak: ${r.problems.join(" | ")}`);
  return r.merged;
};

describe("@tahap-6 pengaturan follow-up: nilai bawaan dan batas", () => {
  // DIUBAH (P108-3): judul "tiga frasa opt-out" dan asersi lama `toEqual(["stop", "berhenti", "jangan kirim lagi"])` menjadi 11 frasa karena daftar bawaan memang diperluas atas perintah pemilik.
  it("DEFAULT_SETTINGS = keputusan pemilik: jam kirim 08.00–21.30 (D-59), FU-1 T+2 jam (D-58), 11 frasa opt-out (D-61: tiga frasa awal + delapan frasa P108-3 = D-66), zona Asia/Jakarta; margin akhir jam kirim 5 menit", () => {
    expect(DEFAULT_SETTINGS.sendStartMinute).toBe(8 * 60);
    expect(DEFAULT_SETTINGS.sendEndMinute).toBe(21 * 60 + 30);
    expect(DEFAULT_SETTINGS.fu1OffsetMinutes).toBe(120);
    expect([...DEFAULT_SETTINGS.optOutPhrases]).toEqual([
      "stop", "berhenti", "jangan kirim lagi",
      "stop kirim pesan", "jangan hubungi saya lagi", "jangan chat saya lagi", "berhenti menghubungi saya", "jgn kirim lagi", "unsubscribe", "stop promosi", "berhenti kirim wa",
    ]);
    expect(DEFAULT_SETTINGS.timezone).toBe("Asia/Jakarta");
    expect(SEND_END_MARGIN_MIN).toBe(5);
    // bawaan itu sendiri sah menurut validator: patch yang sama dengan nilai berlaku diterima dan hasilnya sama (tanpa perubahan nyata)
    expect(mergedOf({ sendStartMinute: 480, sendEndMinute: 1290, fu1OffsetMinutes: 120 })).toEqual(current());
    // P108-3: admin dapat menyimpan daftar bawaan APA ADANYA lewat validator (11 frasa ≤ 30; tiap frasa 2–40 karakter; unik; sudah ternormalisasi ⇒ tersimpan sama persis)
    expect(problemsOf({ optOutPhrases: [...DEFAULT_SETTINGS.optOutPhrases] })).toEqual([]);
    expect(mergedOf({ optOutPhrases: [...DEFAULT_SETTINGS.optOutPhrases] }).optOutPhrases).toEqual([...DEFAULT_SETTINGS.optOutPhrases]);
  });

  it("SETTINGS_LIMITS persis: jam mulai 0–1439, jam berakhir 1–1440, FU-1 15–1320 menit, 1–30 frasa @ 2–40 karakter", () => {
    expect(SETTINGS_LIMITS).toEqual({ startMin: 0, startMax: 1439, endMin: 1, endMax: 1440, fu1Min: 15, fu1Max: 1320, phrasesMin: 1, phrasesMax: 30, phraseLenMin: 2, phraseLenMax: 40 });
  });

  it("batas validator sama dengan CHECK basis data di migrasi 0024 (dibaca statis dari berkas SQL): hours, offset, dan DEFAULT kolom", () => {
    const sql = readFileSync(path.join(root, "drizzle/0024_tahap6_followup_penjadwal.sql"), "utf8");
    expect(sql).toMatch(new RegExp(`"send_start_minute" BETWEEN ${SETTINGS_LIMITS.startMin} AND ${SETTINGS_LIMITS.startMax}`));
    expect(sql).toMatch(new RegExp(`"send_end_minute" BETWEEN ${SETTINGS_LIMITS.endMin} AND ${SETTINGS_LIMITS.endMax}`));
    expect(sql).toMatch(new RegExp(`"fu1_offset_minutes" BETWEEN ${SETTINGS_LIMITS.fu1Min} AND ${SETTINGS_LIMITS.fu1Max}`));
    expect(sql).toMatch(new RegExp(`"send_start_minute" integer DEFAULT ${DEFAULT_SETTINGS.sendStartMinute} NOT NULL`));
    expect(sql).toMatch(new RegExp(`"send_end_minute" integer DEFAULT ${DEFAULT_SETTINGS.sendEndMinute} NOT NULL`));
    expect(sql).toMatch(new RegExp(`"fu1_offset_minutes" integer DEFAULT ${DEFAULT_SETTINGS.fu1OffsetMinutes} NOT NULL`));
    // 0024 adalah RIWAYAT (migrasi tidak ditulis ulang): default kolom saat dibuat = tiga frasa awal D-61. Default SAAT INI (11 frasa, P108-3) dijaga dua tes berikut dan tes migrasi pada database nyata.
    expect(sql).toContain("ARRAY['stop','berhenti','jangan kirim lagi']::text[]");
  });

  /** Isi literal `ARRAY['a','b',…]` (tanpa kurung siku) → daftar teks; gagal bila ada isi selain literal teks dipisah koma. */
  const arrayItems = (body: string): string[] => {
    expect(body.replace(/'[^']*'/g, "").replace(/[,\s]/g, ""), "isi ARRAY[...] hanya literal teks dipisah koma").toBe("");
    return [...body.matchAll(/'([^']*)'/g)].map((x) => x[1]!);
  };

  it("P108-3: DEFAULT kolom `optout_phrases` di skema Drizzle (src/db/schema.ts) = DEFAULT_SETTINGS.optOutPhrases, isi DAN urutan (dua salinan; skema tidak mengimpor modul, jadi kesamaannya dijaga tes ini)", () => {
    const schema = readFileSync(path.join(root, "src/db/schema.ts"), "utf8");
    const defs = [...schema.matchAll(/text\("optout_phrases"\)\.array\(\)\.notNull\(\)\.default\(sql`ARRAY\[([^\]]*)\]::text\[\]`\)/g)];
    expect(defs, "tepat satu definisi kolom optout_phrases di skema").toHaveLength(1);
    expect(arrayItems(defs[0]![1]!), "default skema harus sama dengan DEFAULT_SETTINGS.optOutPhrases").toEqual([...DEFAULT_SETTINGS.optOutPhrases]);
  });

  it("P108-3: migrasi TERAKHIR yang menyebut `optout_phrases` (0025, dibuat dari perubahan skema) mengubah DEFAULT kolom menjadi daftar yang sama dengan DEFAULT_SETTINGS.optOutPhrases", () => {
    const dir = path.join(root, "drizzle");
    const touching = readdirSync(dir).filter((f) => /^\d{4}_.*\.sql$/.test(f)).sort().filter((f) => readFileSync(path.join(dir, f), "utf8").includes("optout_phrases"));
    expect(touching.length, "0024 (membuat kolom) dan sedikitnya satu migrasi sesudahnya (menaikkan default)").toBeGreaterThanOrEqual(2);
    expect(touching[0], "migrasi pertama yang menyebut kolom = 0024").toBe("0024_tahap6_followup_penjadwal.sql");
    const last = touching[touching.length - 1]!;
    const m = readFileSync(path.join(dir, last), "utf8").match(/ALTER COLUMN "optout_phrases" SET DEFAULT ARRAY\[([^\]]*)\]::text\[\]/);
    expect(m, `${last}: harus memuat ALTER COLUMN "optout_phrases" SET DEFAULT ARRAY[...]::text[] (bentuk keluaran drizzle-kit)`).not.toBeNull();
    expect(arrayItems(m![1]!), `${last}: default kolom harus sama dengan DEFAULT_SETTINGS.optOutPhrases`).toEqual([...DEFAULT_SETTINGS.optOutPhrases]);
  });
});

describe("@tahap-6 validateSettingsPatch: patch kosong, kunci tak dikenal, zona waktu", () => {
  it("patch kosong, atau hanya berisi nilai undefined ⇒ ditolak dengan satu masalah 'Tidak ada pengaturan yang diubah.'", () => {
    expect(problemsOf({})).toEqual(["Tidak ada pengaturan yang diubah."]);
    expect(problemsOf({ sendStartMinute: undefined, optOutPhrases: undefined })).toEqual(["Tidak ada pengaturan yang diubah."]);
  });

  it("kunci tak dikenal ditolak dan DISEBUT (dipotong 40 karakter); tidak ditambah masalah 'tidak ada yang diubah'", () => {
    expect(problemsOf({ fu2OffsetMinutes: 5 })).toEqual(["Pengaturan tidak dikenal: fu2OffsetMinutes."]);
    const long = problemsOf({ ["x".repeat(100)]: 1 });
    expect(long).toHaveLength(1);
    expect(long[0]).toContain("x".repeat(40));
    expect(long[0]).not.toContain("x".repeat(41));
  });

  it("`timezone` ditolak (zona mengikuti Pengaturan Organisasi) — juga bila dikirim bersama patch yang sah (seluruh patch gagal)", () => {
    expect(problemsOf({ timezone: "UTC" })).toEqual(["Zona waktu mengikuti Pengaturan Organisasi dan tidak dapat diubah di sini."]);
    const mixed = problemsOf({ timezone: "UTC", sendStartMinute: 420 });
    expect(mixed).toEqual(["Zona waktu mengikuti Pengaturan Organisasi dan tidak dapat diubah di sini."]);
    expect(validateSettingsPatch({ sendStartMinute: 420 }, current()).ok, "patch sah tanpa timezone tetap diterima").toBe(true);
  });
});

describe("@tahap-6 validateSettingsPatch: jam kirim [mulai, berakhir)", () => {
  it("jam mulai: 0 dan 1284 sah; -1, 1440, pecahan, teks, null, NaN ditolak dengan pesan rentang 0–1439", () => {
    expect(mergedOf({ sendStartMinute: 0 }).sendStartMinute).toBe(0);
    expect(mergedOf({ sendStartMinute: 1284 }).sendStartMinute).toBe(1284); // 1290 − 5 = 1285 > 1284: masih ada slot sah
    for (const bad of [-1, 1440, 1.5, "480", null, Number.NaN]) {
      expect(problemsOf({ sendStartMinute: bad }), `mulai = ${String(bad)}`).toEqual(["Jam mulai kirim harus bilangan bulat 0–1439 (menit sejak 00.00)."]);
    }
  });

  it("jam berakhir: 1440 dan 486 sah; 0, 1441 ditolak dengan pesan rentang 1–1440", () => {
    expect(mergedOf({ sendEndMinute: 1440 }).sendEndMinute).toBe(1440);
    expect(mergedOf({ sendEndMinute: 486 }).sendEndMinute).toBe(486); // 486 − 5 = 481 > 480
    for (const bad of [0, 1441, -5, 2.5, "1290", null]) {
      expect(problemsOf({ sendEndMinute: bad }), `berakhir = ${String(bad)}`).toEqual(["Jam berakhir kirim harus bilangan bulat 1–1440 (menit sejak 00.00)."]);
    }
  });

  it("mulai harus lebih awal dari berakhir: mulai 1290 (= berakhir) dan berakhir 400 (< mulai 480) ditolak", () => {
    expect(problemsOf({ sendStartMinute: 1290 })).toEqual(["Jam mulai kirim harus lebih awal dari jam berakhir."]);
    expect(problemsOf({ sendStartMinute: 1300 })).toEqual(["Jam mulai kirim harus lebih awal dari jam berakhir."]);
    expect(problemsOf({ sendEndMinute: 400 })).toEqual(["Jam mulai kirim harus lebih awal dari jam berakhir."]);
    expect(problemsOf({ sendEndMinute: 480 })).toEqual(["Jam mulai kirim harus lebih awal dari jam berakhir."]);
  });

  it("rentang harus lebih dari SEND_END_MARGIN_MIN (5 menit) supaya masih ada slot sah: berakhir − 5 ≤ mulai ditolak; satu menit lebih panjang sah (pasangan batas)", () => {
    const tooShort = `Rentang jam kirim terlalu pendek: harus lebih dari ${SEND_END_MARGIN_MIN} menit (margin keterlambatan worker).`;
    expect(problemsOf({ sendStartMinute: 1285 })).toEqual([tooShort]); // 1290 − 5 = 1285 ≤ 1285
    expect(problemsOf({ sendEndMinute: 485 })).toEqual([tooShort]); // 485 − 5 = 480 ≤ 480
    expect(problemsOf({ sendStartMinute: 600, sendEndMinute: 605 })).toEqual([tooShort]);
    expect(mergedOf({ sendStartMinute: 600, sendEndMinute: 606 })).toMatchObject({ sendStartMinute: 600, sendEndMinute: 606 });
    expect(mergedOf({ sendStartMinute: 1284 }).sendEndMinute).toBe(1290);
    expect(mergedOf({ sendEndMinute: 486 }).sendStartMinute).toBe(480);
  });

  it("jam kirim dinilai pada hasil GABUNGAN patch + nilai berlaku: mulai 1300 saja ditolak (berlaku berakhir 1290), tetapi mulai 1300 bersama berakhir 1400 sah", () => {
    expect(problemsOf({ sendStartMinute: 1300 })).toEqual(["Jam mulai kirim harus lebih awal dari jam berakhir."]);
    expect(mergedOf({ sendStartMinute: 1300, sendEndMinute: 1400 })).toMatchObject({ sendStartMinute: 1300, sendEndMinute: 1400 });
    expect(mergedOf({ sendStartMinute: 600, sendEndMinute: 1200 })).toMatchObject({ sendStartMinute: 600, sendEndMinute: 1200 });
    // nilai berlaku yang berbeda mengubah hasil patch yang sama: berakhir 1100 sah bila berlaku mulai 480, tidak sah bila berlaku mulai 1100
    expect(validateSettingsPatch({ sendEndMinute: 1100 }, current()).ok).toBe(true);
    expect(validateSettingsPatch({ sendEndMinute: 1100 }, { ...current(), sendStartMinute: 1100, sendEndMinute: 1300 }).ok).toBe(false);
  });

  it("jenis nilai jam yang salah tidak memicu masalah jam tambahan (hanya pesan jenis); jam yang sah tidak ikut dilaporkan", () => {
    expect(problemsOf({ sendStartMinute: "480", sendEndMinute: 1290 })).toEqual(["Jam mulai kirim harus bilangan bulat 0–1439 (menit sejak 00.00)."]);
    expect(problemsOf({ sendStartMinute: 480, sendEndMinute: "x" })).toEqual(["Jam berakhir kirim harus bilangan bulat 1–1440 (menit sejak 00.00)."]);
  });
});

describe("@tahap-6 validateSettingsPatch: offset FU-1 dan penggabungan patch parsial", () => {
  it("offset FU-1: 15 dan 1320 sah; 14, 1321, 90.5, teks ditolak dengan pesan rentang", () => {
    expect(mergedOf({ fu1OffsetMinutes: 15 }).fu1OffsetMinutes).toBe(15);
    expect(mergedOf({ fu1OffsetMinutes: 1320 }).fu1OffsetMinutes).toBe(1320);
    expect(mergedOf({ fu1OffsetMinutes: 90 }).fu1OffsetMinutes).toBe(90);
    for (const bad of [14, 1321, 90.5, "120", 0, -1]) {
      expect(problemsOf({ fu1OffsetMinutes: bad }), `offset = ${String(bad)}`).toEqual(["Waktu FU-1 harus bilangan bulat 15–1320 menit setelah pesan pelanggan."]);
    }
  });

  it("patch parsial hanya mengubah bagian yang diberikan; bagian lain tetap, termasuk zona waktu berlaku", () => {
    const cur = { ...current(), timezone: "Asia/Makassar" };
    expect(mergedOf({ fu1OffsetMinutes: 90 }, cur)).toEqual({ ...cur, fu1OffsetMinutes: 90 });
    expect(mergedOf({ sendStartMinute: 420 }, cur)).toEqual({ ...cur, sendStartMinute: 420 });
    expect(mergedOf({ optOutPhrases: ["selesai"] }, cur)).toEqual({ ...cur, optOutPhrases: ["selesai"] });
    expect(mergedOf({ sendStartMinute: 420, sendEndMinute: 1200, fu1OffsetMinutes: 60, optOutPhrases: ["selesai", "cukup"] }, cur))
      .toEqual({ ...cur, sendStartMinute: 420, sendEndMinute: 1200, fu1OffsetMinutes: 60, optOutPhrases: ["selesai", "cukup"] });
  });

  it("fungsi murni: nilai berlaku tidak dimutasi dan daftar frasa hasil adalah SALINAN (bukan rujukan yang sama)", () => {
    const cur = current();
    const snapshot = JSON.parse(JSON.stringify(cur)) as FollowUpSettings;
    const merged = mergedOf({ fu1OffsetMinutes: 90 }, cur);
    expect(cur).toEqual(snapshot);
    expect(merged.optOutPhrases).not.toBe(cur.optOutPhrases);
    merged.optOutPhrases.push("tambahan");
    expect(cur.optOutPhrases).toEqual(snapshot.optOutPhrases);
    mergedOf({ optOutPhrases: ["selesai"] }, cur);
    expect(cur).toEqual(snapshot);
  });

  it("SEMUA masalah dilaporkan sekaligus (urutan: jam, offset, frasa), supaya admin tidak memperbaiki satu per satu", () => {
    expect(problemsOf({ sendStartMinute: -1, fu1OffsetMinutes: 5, optOutPhrases: [] })).toEqual([
      "Jam mulai kirim harus bilangan bulat 0–1439 (menit sejak 00.00).",
      "Waktu FU-1 harus bilangan bulat 15–1320 menit setelah pesan pelanggan.",
      "Daftar kata opt-out harus berisi 1–30 frasa.",
    ]);
    const withUnknown = problemsOf({ foo: 1, fu1OffsetMinutes: 5 });
    expect(withUnknown).toHaveLength(2);
    expect(withUnknown).toContain("Pengaturan tidak dikenal: foo.");
  });
});

describe("@tahap-6 validateSettingsPatch: frasa opt-out (D-61)", () => {
  it("frasa dinormalisasi: huruf kecil, tanda baca dibuang, spasi dirapatkan, lebar penuh/beraksen menjadi ASCII", () => {
    expect(mergedOf({ optOutPhrases: ["  STOP!! ", "Berhenti", "Jangan   kirim   LAGI"] }).optOutPhrases).toEqual(["stop", "berhenti", "jangan kirim lagi"]);
    expect(mergedOf({ optOutPhrases: ["Hentikän", "ＳＴＯＰ"] }).optOutPhrases).toEqual(["hentikan", "stop"]);
    expect(mergedOf({ optOutPhrases: ["tidak usah kirim-kirim"] }).optOutPhrases).toEqual(["tidak usah kirim kirim"]);
  });

  it("urutan frasa dipertahankan; patch yang sama dengan nilai berlaku (hanya beda huruf/tanda baca) menghasilkan daftar IDENTIK (dasar 'tanpa perubahan')", () => {
    expect(mergedOf({ optOutPhrases: ["Jangan kirim lagi", "stop", "BERHENTI"] }).optOutPhrases).toEqual(["jangan kirim lagi", "stop", "berhenti"]);
    expect(mergedOf({ optOutPhrases: ["STOP", "Berhenti", "jangan kirim lagi!"] }).optOutPhrases).toEqual(current().optOutPhrases);
  });

  it("frasa kembar SESUDAH normalisasi ditolak dengan menyebut nomor urut frasa kedua", () => {
    expect(problemsOf({ optOutPhrases: ["Stop", "stop!"] })).toEqual(["Frasa opt-out ke-2 kembar dengan frasa lain."]);
    expect(problemsOf({ optOutPhrases: ["selesai", "berhenti", "SELESAI."] })).toEqual(["Frasa opt-out ke-3 kembar dengan frasa lain."]);
  });

  it("panjang frasa 2–40 karakter SESUDAH normalisasi: 'a', '!!' (menjadi kosong), 41 huruf ditolak; 'ok' dan 40 huruf sah", () => {
    const len = "Frasa opt-out ke-1 harus 2–40 karakter.";
    expect(problemsOf({ optOutPhrases: ["a"] })).toEqual([len]);
    expect(problemsOf({ optOutPhrases: ["!!"] })).toEqual([len]);
    expect(problemsOf({ optOutPhrases: ["a".repeat(41)] })).toEqual([len]);
    expect(mergedOf({ optOutPhrases: ["ok"] }).optOutPhrases).toEqual(["ok"]);
    expect(mergedOf({ optOutPhrases: ["a".repeat(40)] }).optOutPhrases).toEqual(["a".repeat(40)]);
  });

  it("jumlah frasa 1–30: daftar kosong dan 31 frasa ditolak; 1 dan 30 frasa sah", () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => `frasa uji ${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))}`);
    const range = "Daftar kata opt-out harus berisi 1–30 frasa.";
    expect(problemsOf({ optOutPhrases: [] })).toEqual([range]);
    expect(problemsOf({ optOutPhrases: many(31) })).toEqual([range]);
    expect(mergedOf({ optOutPhrases: many(30) }).optOutPhrases).toHaveLength(30);
    expect(mergedOf({ optOutPhrases: many(1) }).optOutPhrases).toHaveLength(1);
  });

  it("bukan daftar teks: bukan array, butir bukan teks ditolak dengan pesan khusus; semua butir bermasalah dilaporkan sekaligus", () => {
    expect(problemsOf({ optOutPhrases: "stop" })).toEqual(["Daftar kata opt-out harus berupa daftar teks."]);
    expect(problemsOf({ optOutPhrases: 5 })).toEqual(["Daftar kata opt-out harus berupa daftar teks."]);
    expect(problemsOf({ optOutPhrases: [1] })).toEqual(["Frasa opt-out ke-1 bukan teks."]);
    expect(problemsOf({ optOutPhrases: ["selesai", null, "a"] })).toEqual(["Frasa opt-out ke-2 bukan teks.", "Frasa opt-out ke-3 harus 2–40 karakter."]);
  });

  it("frasa bermasalah tidak membuat hasil sah: validator mengembalikan ok:false (tidak ada 'merged' sebagian yang bisa tertulis)", () => {
    const r = validateSettingsPatch({ optOutPhrases: ["Stop", "stop"] }, current());
    expect(r.ok).toBe(false);
    expect("merged" in r).toBe(false);
  });
});

describe("@tahap-6 registri izin follow-up (ADR-0047): hanya bertambah", () => {
  /** Kunci registri SEBELUM PR B1 (git HEAD main 69b8b9e): "kunci:channelScoped:available". Tidak boleh berubah. */
  const OLD = [
    "user.manage:false:true", "role.manage:false:true", "team.manage:false:true", "channel.view:true:true", "channel.manage:true:true", "chat.view:true:true", "chat.reply:true:true", "ai.toggle:true:true",
    "chat.transfer:true:true", "quickreply.manage:true:true", "agent.manage:true:true", "knowledge.manage:true:true", "label.manage:true:true", "pipeline.manage:true:true", "template_followup.manage:true:false",
    "template.view:true:true", "template.sync:true:true", "template.send:true:true", "report.view:true:true", "data.export:true:true", "audit.view:false:true", "integration.test:true:true",
    "integration.history_sync:true:true", "chat.assign:true:true", "chat.note:true:true", "killswitch.channel:true:true", "agent.view:true:true", "agent.publish:true:true", "agent.place:true:true",
    "programcard.manage:true:true", "programcard.publish:true:true", "knowledge.publish:true:true", "ai.simulator:false:true", "ai.testset:true:false", "ai.audit:true:false", "label.view:true:true",
    "label.apply:true:true", "labelrule.view:true:true", "labelrule.manage:true:true", "labelrule.simulate:true:true", "pipeline.view:true:true", "pipeline.create:true:true", "pipeline.update:true:true",
    "pipeline.archive:true:true", "killswitch.manage:false:true",
  ];

  it("`followup.manage` global (tidak bercakupan channel) dan `followup.control` bercakupan channel; keduanya tersedia, berlabel, dan dapat didelegasikan (bukan khusus Super Admin)", () => {
    expect(PERMISSION_META["followup.manage"]).toMatchObject({ key: "followup.manage", channelScoped: false, available: true });
    expect(PERMISSION_META["followup.control"]).toMatchObject({ key: "followup.control", channelScoped: true, available: true });
    for (const k of ["followup.manage", "followup.control"]) {
      expect(PERMISSION_META[k]!.label.length, `${k}: label`).toBeGreaterThan(10);
      expect(PERMISSION_META[k]!.superAdminOnlyGrant, k).toBeUndefined();
    }
    expect(PERMISSIONS.filter((p) => p.key.startsWith("followup.")).map((p) => p.key).sort()).toEqual(["followup.control", "followup.manage"]);
  });

  it("kunci registri unik, dan SEMUA kunci lama (sebelum PR B1) tetap ada dengan channelScoped/available yang sama; kedua izin follow-up adalah kunci baru", () => {
    const keys = PERMISSIONS.map((p) => p.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(OLD).toHaveLength(new Set(OLD.map((o) => o.split(":")[0])).size); // daftar acuan sendiri tanpa kembar
    for (const o of OLD) {
      const [key, scoped, avail] = o.split(":") as [string, string, string];
      expect(PERMISSION_META[key], `kunci lama hilang: ${key}`).toBeTruthy();
      expect(`${key}:${PERMISSION_META[key]!.channelScoped}:${PERMISSION_META[key]!.available}`, key).toBe(`${key}:${scoped}:${avail}`);
    }
    const oldKeys = new Set(OLD.map((o) => o.split(":")[0]));
    expect(keys.filter((k) => !oldKeys.has(k)), "kunci baru sejak PR B1 memuat kedua izin follow-up").toEqual(expect.arrayContaining(["followup.control", "followup.manage"]));
    // izin cadangan Tahap 6 tidak berubah: tetap "Belum tersedia" (PR C yang memutuskan nasibnya)
    expect(PERMISSION_META["template_followup.manage"]).toMatchObject({ channelScoped: true, available: false });
  });

  it("ACTION_PERMISSION.followup = followup.control; pemetaan aksi lain tidak berubah; setiap aksi memetakan ke izin yang terdaftar", () => {
    expect(ACTION_PERMISSION.followup).toBe("followup.control");
    expect(ACTION_PERMISSION).toMatchObject({
      view: "chat.view", reply: "chat.reply", note: "chat.note", ai: "ai.toggle", assign: "chat.assign", transfer: "chat.transfer",
      label: "label.apply", label_view: "label.view", pipeline: "pipeline.create", template: "template.send",
    });
    for (const [action, perm] of Object.entries(ACTION_PERMISSION)) expect(PERMISSION_META[perm], `aksi ${action} → izin ${perm}`).toBeTruthy();
    expect(Object.keys(ACTION_PERMISSION), "aksi `followup` ada di peta aksi percakapan").toContain("followup");
  });

  it("mesin izin untuk `followup.manage`: hanya cakupan 'semua' (grant satu channel diabaikan), penolakan di channel mana pun mencabutnya; Super Admin selalu boleh", () => {
    expect(new PermissionSet(false, [g("followup.manage", true)]).can("followup.manage")).toBe(true);
    expect(new PermissionSet(false, [g("followup.manage", false, [A])]).can("followup.manage"), "grant bercakupan channel pada izin global diabaikan").toBe(false);
    expect(new PermissionSet(false, [g("followup.manage", true)], [g("followup.manage", false, [B])]).can("followup.manage"), "penolakan sebagian pun mencabut izin global").toBe(false);
    expect(new PermissionSet(false, [g("followup.manage", true)], [g("followup.manage", true)]).can("followup.manage")).toBe(false);
    expect(new PermissionSet(false).can("followup.manage"), "default menolak").toBe(false);
    expect(new PermissionSet(true).can("followup.manage")).toBe(true);
  });

  it("mesin izin untuk `followup.control`: berlaku per channel (A tidak membuka B), penolakan per pengguna mengalahkan izin, tanpa channel berarti 'semua channel'; izin manage TIDAK membuka control (dan sebaliknya)", () => {
    const onA = new PermissionSet(false, [g("followup.control", false, [A])]);
    expect(onA.can("followup.control", A)).toBe(true);
    expect(onA.can("followup.control", B)).toBe(false);
    expect(onA.can("followup.control"), "tanpa channelId = semua channel").toBe(false);
    expect(onA.canAny("followup.control")).toBe(true);
    const all = new PermissionSet(false, [g("followup.control", true)], [g("followup.control", false, [B])]);
    expect(all.can("followup.control", A)).toBe(true);
    expect(all.can("followup.control", B), "penolakan spesifik pengguna menang").toBe(false);
    expect(all.deniesChannel("followup.control", B)).toBe(true);
    expect(all.deniesChannel("followup.control", A)).toBe(false);
    const manageOnly = new PermissionSet(false, [g("followup.manage", true)]);
    expect(manageOnly.can("followup.control", A)).toBe(false);
    expect(manageOnly.canAny("followup.control")).toBe(false);
    const controlOnly = new PermissionSet(false, [g("followup.control", true)]);
    expect(controlOnly.can("followup.manage")).toBe(false);
  });
});
