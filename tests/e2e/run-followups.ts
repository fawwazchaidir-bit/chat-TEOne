/**
 * Pembantu E2E Tahap 6 PR C (Golden G7 versi SIMULASI): menjalankan penjadwal dan runner follow-up ASLI (`src/modules/follow-up`) dengan JAM SIMULASI terhadap database E2E dan MOCK Graph lokal, dari proses terpisah
 * (`node --import tsx tests/e2e/run-followups.ts ...`, pola `prepare-db.ts`). Tidak ada kode `src/` yang diubah dan tidak ada logika follow-up yang ditiru di sini: hanya memanggil fungsi produksi yang sama dengan worker
 * (`scripts/worker.ts` → `runMaintenance` → `runDueFollowUps()`), tetapi dengan `now` yang dipilih spec. Hasilnya BUKAN bukti perilaku Meta nyata dan BUKAN bukti worker berdenyut (tidak ada penjadwalan berkala di E2E).
 *
 * Dua perintah (argumen pertama):
 *  • `<ISO UTC>` (mis. `2026-12-28T05:01:00.000Z`) [`--tanpa-kuras`]: SATU siklus `runDueFollowUps({ now: <ISO>, drainInbound })` — kuras antrean masuk (bawaan, seperti worker; `--tanpa-kuras` mematikannya),
 *    penyapuan, klaim, titik komit, dan kirim ke mock. Mencetak `RunSummary` sebagai SATU baris JSON di stdout. Jam simulasi dipakai untuk SEMUA keputusan waktu (jatuh tempo, jam kirim, jendela layanan, batas
 *    keterlambatan), sehingga hasilnya tidak bergantung pada jam dinding mesin maupun zona waktu proses. Catatan jujur: bagian yang memakai jam nyata di luar parameter `now` (pemeriksaan jendela layanan di
 *    `executeSend`, cap waktu baris basis data) tetap memakai jam dinding; spec memilih jam simulasi yang selalu di dalam jendela layanan percakapan uji, jadi keduanya konsisten.
 *  • `jadwalkan <idPercakapan> <idPesanPemicu> <idPesanBalasanAi>`: memanggil `scheduleFollowUpAfterAiReply` (fungsi PRODUKSI yang dipanggil `ai-reply.ts` sesudah jawaban AI diterima penyedia) pada jam nyata dan
 *    mencetak `{ scheduleId, reason? }`. Balasan AI-nya sendiri disemai spec lewat SQL (pipeline AI nyata → hook jadwal dibuktikan tes integrasi `tahap6-followup-jadwal.test.ts`, bukan di sini).
 *
 * PENGAMAN (AGENTS §3.6, §3.1): menolak berjalan bila APP_ENV production, bila DATABASE_URL bukan database E2E, atau bila basis Graph bukan mock lokal (127.0.0.1/localhost); jadi pembantu ini tidak pernah dapat mengirim
 * ke Meta nyata maupun menyentuh database lain. Pengiriman tetap tunduk pada daftar penerima uji (`recipientAllowed`). Keluaran stderr hanya label galat tanpa isi chat.
 */
import { E2E_APP_URL, E2E_GRAPH_PORT } from "./env";

const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
const LOOPBACK = new Set(["127.0.0.1", "localhost"]);

function assertSafeTarget(): void {
  if (process.env.APP_ENV === "production") throw new Error("menolak: APP_ENV production");
  if (process.env.DATABASE_URL !== E2E_APP_URL) throw new Error("menolak: DATABASE_URL bukan database E2E");
  const base = process.env.META_GRAPH_BASE_URL ?? "";
  let u: URL;
  try { u = new URL(base); } catch { throw new Error("menolak: META_GRAPH_BASE_URL tidak sah"); }
  if (!LOOPBACK.has(u.hostname) || u.port !== String(E2E_GRAPH_PORT)) throw new Error("menolak: basis Graph bukan mock lokal E2E");
}

/** Menulis satu baris ke `stream` lalu keluar SETELAH tertulis (keluar langsung dapat memotong keluaran pada pipa). */
const finish = (stream: NodeJS.WriteStream, line: string, code: number): void => { stream.write(`${line}\n`, () => process.exit(code)); };

async function main(): Promise<string> {
  assertSafeTarget();
  const [cmd = "", ...rest] = process.argv.slice(2);
  const { closeDb } = await import("../../src/db/client");
  try {
    if (cmd === "jadwalkan") {
      const [conversationId, coverageMessageId, replyMessageId] = rest;
      if (!conversationId || !coverageMessageId || !replyMessageId) throw new Error("pemakaian: jadwalkan <idPercakapan> <idPesanPemicu> <idPesanBalasanAi>");
      const { scheduleFollowUpAfterAiReply } = await import("../../src/modules/follow-up/schedule");
      return JSON.stringify(await scheduleFollowUpAfterAiReply({ conversationId, coverageMessageId, replyMessageId }));
    }
    if (!ISO_UTC.test(cmd) || Number.isNaN(new Date(cmd).getTime())) throw new Error("pemakaian: <ISO UTC, mis. 2026-12-28T05:01:00.000Z> [--tanpa-kuras] | jadwalkan <idPercakapan> <idPesanPemicu> <idPesanBalasanAi>");
    const { runDueFollowUps } = await import("../../src/modules/follow-up/runner");
    return JSON.stringify(await runDueFollowUps({ now: new Date(cmd), drainInbound: !rest.includes("--tanpa-kuras") }));
  } finally {
    await closeDb();
  }
}

// `process.exit` eksplisit (sesudah keluaran tertulis): modul produksi yang diimpor dapat meninggalkan pewaktu/koneksi yang menahan proses tetap hidup.
main().then((out) => finish(process.stdout, out, 0)).catch((e) => finish(process.stderr, `[run-followups] gagal: ${e instanceof Error ? `${e.name}: ${e.message}` : "galat tidak dikenal"}`, 1));
