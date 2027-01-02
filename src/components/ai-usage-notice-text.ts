/**
 * Teks banner "pemakaian sumber oleh AI" di halaman AI Agents, Knowledge, Kartu Program, dan Jadwal Aktif (ADR-0052). Murni (tanpa React, tanpa database, tanpa impor modul server) supaya
 * diuji unit tanpa render dan boleh diimpor komponen klien — pola yang sama dengan `feature-off-state.ts`.
 *
 * DUA keadaan per halaman, mengikuti nilai flag `ai_answers` yang dibaca SERVER (`page.tsx` → prop `aiAnswersOn`):
 *  • `mati`    — AI tidak menjawab pelanggan karena fitur Jawaban AI dimatikan (satu kalimat jangkar yang sama di keempat halaman).
 *  • `menyala` — menjelaskan SYARAT sumber dipakai AI (terbit/aktif, dua pihak setuju). Flag menyala BUKAN bukti bahwa AI menjawab di sebuah chat (AGENTS.md §3.7): kill switch, penempatan agent di
 *    channel, dan status AI tiap chat tetap menentukan. Teks ini tidak boleh memuat klaim "AI aktif", "sudah/sedang menjawab", "terbukti", "terhubung" (dikunci
 *    tests/unit/tahap4-banner-ai-flag-units.test.ts).
 *
 * Tiap syarat yang ditulis di sini dibaca dari kode pipeline jawab (bukan dari ingatan):
 *  • agent: `createAiReplyJob` dan `checkPreconditions` (`automation/ai-reply.ts`) — penempatan aktif di channel, agent `aktif` dengan versi `terbit`, status AI chat Aktif, kill switch, pesan layak,
 *    jendela layanan, penerima uji (non-production atau channel mode uji; `conversations-messages/recipients.ts`), batas balasan (D-29) dan batas biaya;
 *  • knowledge: `searchForAgent` (`knowledge/service.ts`) — agent aktif + versi terbit yang MEMILIH sumber, sumber `aktif` dengan versi `terbit`, sumber mengizinkan agent (shared) atau milik agent itu;
 *    potongan masuk instruksi sistem yang dikirim UTUH ke provider AI (`ai-agents/privacy.ts`);
 *  • kartu: `loadAgentRuntime` (`automation/ai-context.ts`) — dipilih versi terbit agent, kartu `aktif` dengan versi `terbit`, dan baris `program_card_agents` (kartu mengizinkan agent);
 *  • jadwal: `listOfferableBatches` + `bolehDitawarkan` (`program-cards`) — baris `terbit` dengan status efektif terbuka, hanya untuk KODE dari kartu yang lolos; tautan disisipkan kode, tidak diberikan ke model.
 *
 * Teks "mati" tidak menjanjikan apa pun tentang keadaan sesudah flag dinyalakan selain syarat di atas. Banner mencerminkan keadaan saat halaman dimuat (halaman `force-dynamic`).
 *
 * LIPAT UNTUK LAYAR HP: teks "menyala" panjang (±10–20 baris pada lebar 390px), jadi tiap halaman dipecah menjadi `AI_USAGE_LEAD` (kalimat awal yang SELALU terlihat, sampai dan termasuk kalimat yang memuat
 * jangkar `Fitur Jawaban AI menyala`) dan `AI_USAGE_DETAIL` (sisanya, dilipat di layar sempit di bawah ringkasan `AI_USAGE_SUMMARY_LABEL`). Pemecahan ini HANYA memotong teks di batas kalimat: `plainText([...LEAD, ...DETAIL])`
 * sama persis dengan teks "menyala" sebelum dilipat (dikunci snapshot literal di tests/unit/tahap4-banner-ai-flag-units.test.ts) — tanpa urutan ulang, tanpa klaim baru. `AI_USAGE_NOTICE[page].menyala` tetap
 * diekspor (dibangun dari LEAD + DETAIL) untuk pemeriksa lama; keadaan "mati" tidak berubah (satu paragraf). Tanda batas kalimat (spasi antar-kalimat) jatuh di ujung LEAD.
 */
export type Seg = string | { b: string } | { i: string } | { code: string };
export type AiUsagePage = "ai-agents" | "knowledge" | "kartu-program" | "jadwal-aktif";
export type AiUsageState = "mati" | "menyala";

/** Jangkar per keadaan (satu segmen tebal per teks). E2E dan unit mencarinya persis. */
export const AI_USAGE_ANCHOR: Readonly<Record<AiUsageState, string>> = {
  mati: "AI tidak menjawab pelanggan karena fitur Jawaban AI dimatikan",
  menyala: "Fitur Jawaban AI menyala",
};
const FLAG = { code: "ai_answers" } as const;
const MATI = { b: AI_USAGE_ANCHOR.mati } as const;
const MENYALA = { b: AI_USAGE_ANCHOR.menyala } as const;

/** Label ringkasan (<summary>) yang membuka rincian syarat pada keadaan menyala. */
export const AI_USAGE_SUMMARY_LABEL = "Syarat selengkapnya";

/** Bagian yang SELALU terlihat (keadaan menyala): memuat jangkar; panjang polos <= 340 karakter (dikunci unit). */
export const AI_USAGE_LEAD: Readonly<Record<AiUsagePage, readonly Seg[]>> = {
  "ai-agents": [MENYALA, " (flag ", FLAG, "), tetapi itu belum berarti AI menjawab di sebuah chat. "],
  knowledge: [MENYALA, " (flag ", FLAG, "), tetapi itu belum berarti AI menjawab di sebuah chat. "],
  "kartu-program": [
    { b: "Sumber harga/jadwal/link adalah JADWAL AKTIF" }, ", bukan kartu (D-25). Kartu berisi fakta, syarat, alur, dan jawaban cepat. ", MENYALA, " (flag ", FLAG, "), tetapi itu belum berarti AI menjawab di sebuah chat. ",
  ],
  "jadwal-aktif": [
    { b: "JADWAL AKTIF adalah satu-satunya sumber" }, " tanggal, cut-off, harga, DP, dan link (D-25). ", { b: "Status efektif dihitung sistem" }, ": terbuka hanya bila Status = Buka ", { i: "dan" },
    " cut-off belum lewat (WIB; tepat pada cut-off sudah tutup). ", MENYALA, " (flag ", FLAG, "), tetapi itu belum berarti AI menjawab di sebuah chat. ",
  ],
};

/** Sisa teks keadaan menyala (syarat rinci): dilipat di layar sempit; tidak kosong dan tidak memuat jangkar (dikunci unit). */
export const AI_USAGE_DETAIL: Readonly<Record<AiUsagePage, readonly Seg[]>> = {
  "ai-agents": [
    "AI hanya menjawab chat bila channel-nya punya ", { b: "penempatan agent" }, " (agent berstatus aktif dan punya versi ", { b: "terbit" },
    "; draft tidak dipakai), status AI chat itu Aktif, dan kill switch (chat, channel, fitur, atau global) tidak menyala; pemeriksaan lain sebelum kirim (pesan layak, jendela layanan, batas balasan dan biaya) tetap berlaku. ",
    "Di lingkungan non-production atau channel mode uji, jawaban hanya dikirim ke nomor di daftar Penerima uji (menu Alat uji integrasi). Sumber dibaca hanya bila ", { b: "dua pihak setuju" }, ": versi terbit agent ", { i: "memilih" },
    " sumber dan sumber ", { i: "mengizinkan" }, " agent. Harga, jadwal, dan link hanya dari Jadwal Aktif. Halaman ini bukan bukti bahwa sebuah chat sedang dijawab AI.",
  ],
  knowledge: [
    "Knowledge dibaca AI hanya bila sumbernya ", { b: "aktif" }, ", yang dibaca adalah versi ", { b: "terbit" }, " (draft tidak pernah dibaca), sumber itu ", { b: "dipilih" },
    " oleh versi terbit agent yang berstatus aktif, dan sumbernya ", { b: "diizinkan" }, " untuk agent itu (knowledge khusus agent hanya untuk agent pemiliknya). Potongan yang dibaca ikut dikirim ke provider AI. ",
    "Dibaca tidak sama dengan menjawab: kill switch, penempatan agent di channel, dan status AI tiap chat tetap menentukan apakah sebuah chat dijawab. Harga, jadwal, dan link ", { b: "tidak" },
    " diambil dari sini (hanya dari Jadwal Aktif). Jangan unggah data pelanggan atau rahasia.",
  ],
  "kartu-program": [
    "Kartu dipakai AI hanya bila kartunya ", { b: "Aktif" },
    ", yang dipakai adalah versi ", { b: "terbit" }, " (draft tidak pernah dipakai), versi terbit agent ", { i: "memilih" }, " kartu itu, dan kartu ", { i: "mengizinkan" },
    " agent itu. Ringkasan kartu yang diizinkan dan teks kartu yang relevan ikut dikirim ke provider AI. Dipakai tidak sama dengan menjawab: kill switch, penempatan agent di channel, dan status AI tiap chat tetap menentukan apakah sebuah chat dijawab.",
  ],
  "jadwal-aktif": [
    "AI hanya boleh menawarkan baris yang ", { b: "Terbit" },
    " dan berstatus efektif terbuka saat itu, hanya untuk KODE dari kartu yang dipakai agent (kartu Aktif, terbit, dipilih agent, dan mengizinkan agent); harga, tanggal, dan link dalam jawaban diperiksa kode terhadap baris ini, dan link disisipkan sistem. ",
    "Baris terbuka (tanpa link) ikut dikirim ke provider AI. Itu bukan bukti bahwa sebuah chat sedang dijawab AI: kill switch, penempatan agent di channel, dan status AI tiap chat tetap menentukan. Mengubah data penawaran pada baris terbit mengembalikannya ke ",
    { b: "draft" }, " (termasuk membuka kembali baris yang sudah ditutup), dan baris itu tidak ditawarkan sampai diterbitkan ulang; menutup (Tutup/Penuh) tidak.",
  ],
};

export const AI_USAGE_NOTICE: Readonly<Record<AiUsagePage, Readonly<Record<AiUsageState, readonly Seg[]>>>> = {
  "ai-agents": {
    mati: [
      MATI, " (flag ", FLAG, " mati; hanya Super Admin yang dapat menyalakannya di Kill switch & flag). Halaman ini tetap mengatur agent, sumber yang boleh dibaca, dan penempatannya, tetapi pesan pelanggan baru tidak dijawab AI selama flag itu mati (job yang sudah berjalan saat flag dimatikan dapat selesai). Sumber dibaca hanya bila ",
      { b: "dua pihak setuju" }, ": versi agent ", { i: "memilih" }, " sumber dan sumber ", { i: "mengizinkan" }, " agent. Harga, jadwal, dan link hanya dari Jadwal Aktif.",
    ],
    menyala: [...AI_USAGE_LEAD["ai-agents"], ...AI_USAGE_DETAIL["ai-agents"]],
  },
  knowledge: {
    mati: [
      MATI, " (flag ", FLAG, " mati), jadi knowledge ini tidak dibaca AI untuk pelanggan. Bila fitur dinyalakan, hanya versi ", { b: "terbit" }, " dari sumber ", { b: "aktif" },
      " yang boleh dibaca, dan hanya oleh agent yang ", { b: "dipilih" }, " versi terbit agent itu ", { i: "dan" }, " ", { b: "diizinkan" }, " sumbernya. Harga, jadwal, dan link ", { b: "tidak" },
      " diambil dari sini (hanya dari Jadwal Aktif). Jangan unggah data pelanggan atau rahasia.",
    ],
    menyala: [...AI_USAGE_LEAD.knowledge, ...AI_USAGE_DETAIL.knowledge],
  },
  "kartu-program": {
    mati: [
      { b: "Sumber harga/jadwal/link adalah JADWAL AKTIF" }, ", bukan kartu (D-25). Kartu berisi fakta, syarat, alur, dan jawaban cepat. ", MATI, " (flag ", FLAG, " mati), jadi kartu tidak dipakai AI untuk pelanggan. Bila fitur dinyalakan, hanya versi ",
      { b: "terbit" }, " dari kartu yang ", { b: "Aktif" }, " yang boleh dipakai.",
    ],
    menyala: [...AI_USAGE_LEAD["kartu-program"], ...AI_USAGE_DETAIL["kartu-program"]],
  },
  "jadwal-aktif": {
    mati: [
      { b: "JADWAL AKTIF adalah satu-satunya sumber" }, " tanggal, cut-off, harga, DP, dan link (D-25). ", { b: "Status efektif dihitung sistem" }, ": terbuka hanya bila Status = Buka ", { i: "dan" },
      " cut-off belum lewat (WIB; tepat pada cut-off sudah tutup). ", MATI, " (flag ", FLAG, " mati), jadi tidak ada baris yang ditawarkan AI kepada pelanggan. Bila fitur dinyalakan, hanya baris ", { b: "Terbit" },
      " dengan status efektif terbuka yang boleh ditawarkan. Mengubah data penawaran pada baris terbit mengembalikannya ke ", { b: "draft" }, "; menutup (Tutup/Penuh) tidak.",
    ],
    menyala: [...AI_USAGE_LEAD["jadwal-aktif"], ...AI_USAGE_DETAIL["jadwal-aktif"]],
  },
};

/** Teks polos sebuah banner (tanpa markup): dipakai uji unit dan pemeriksaan E2E. */
export function plainText(segs: readonly Seg[]): string {
  return segs.map((s) => (typeof s === "string" ? s : "b" in s ? s.b : "i" in s ? s.i : s.code)).join("");
}
