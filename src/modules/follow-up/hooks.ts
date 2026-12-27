/**
 * Antarmuka follow-up untuk modul LAIN (ingest, ai-state, inbox, eskalasi, penanda tinjau) — Tahap 6 PR B1 (ADR-0046 §6, ADR-0047).
 * Modul lain HANYA boleh mengimpor dari berkas ini atau dari berkas daun `./cancel` — BUKAN dari barrel `@/modules/follow-up`
 * (barrel membawa runner/schedule yang mengimpor `conversations-messages` dan `automation`, sehingga membuat siklus impor).
 *
 * Impor di sini hanya DAUN dan layanan ringan: `./cancel`, `./constants`, `./optout`, `./settings`, `./controls`. Tidak satu pun dari berkas itu (secara transitif) mengimpor
 * `conversations-messages` (hanya `conversations-messages/access`, berkas daun tanpa impor ke barrel), `inbox`, atau `automation`, sehingga `conversations-messages/ingest.ts` →
 * `follow-up/hooks` tidak menutup siklus. JAGA sifat ini: bila `controls.ts`/`settings.ts` kelak mengimpor barrel `@/modules/conversations-messages`, siklusnya tertutup lewat berkas ini.
 *
 * Semua fungsi di sini dipanggil DI DALAM transaksi penyebabnya, dengan baris percakapan SUDAH terkunci (`FOR UPDATE`, atau lewat trigger `messages_bump_conversation` pada INSERT pesan). Urutan kunci:
 * baris percakapan DULU, lalu baris jadwal, lalu baris langkah (`cancelFollowUps` meng-UPDATE jadwal lebih dulu, baru langkah). Titik komit runner mengunci dalam urutan yang sama.
 * Transaksi runner di LUAR titik komit (penutupan pasca-kirim, penutupan di blok catch, tahap sebelum kirim, penyapu) TIDAK mengunci percakapan; agar tidak berpapasan terbalik dengan hook ini, mereka mengunci JADWAL
 * lebih dulu baru langkah (`lockSchedule` di `runner.ts`) dan tidak pernah meminta kunci percakapan sesudahnya. Dengan begitu tidak ada siklus tunggu di antara hook dan runner. Jaminan ini bergantung pada
 * KEDUA sisi memegang urutannya; jangan menambah penulisan langkah/jadwal tanpa mengikuti urutan itu (lihat "URUTAN KUNCI" di kepala `runner.ts`).
 */
import { eq } from "drizzle-orm";
import { featureFlagOverrides } from "@/db/schema";
import type { Executor } from "@/db/client";
import { safeErrorLabel } from "@/lib/safe-error";
import { cancelFollowUps } from "./cancel";
import { DEFAULT_SETTINGS } from "./constants";
import { recordCustomerOptOut } from "./controls";
import { detectOptOutPhrase } from "./optout";
import { getFollowUpSettings } from "./settings";

export { cancelFollowUps, type CancelOpts } from "./cancel";
export type { CancelReason } from "./constants";

/** Masukan hook pesan pelanggan. `type` = jenis hasil klasifikasi ingest (`text`/`image`/`document`/`unsupported`); `body` = teks atau keterangan media. */
export type CustomerMessageIngestedArgs = { conversationId: string; messageId: string; type: string; body: string | null; now?: Date };

/**
 * Frasa opt-out yang berlaku untuk mendeteksi pesan teks. Dua lapis pengaman (urutan penting):
 *  1. Pengaturan dibaca LEBIH DULU dan SEBELUM menulis apa pun, di dalam SAVEPOINT. Galat SQL di dalam transaksi Postgres membuat SELURUH transaksi
 *     ingest "aborted" (semua perintah sesudahnya ditolak) — tanpa savepoint, satu galat baca pengaturan akan menggagalkan ingest dan membuat
 *     `cancelFollowUps` di bawah ikut gagal. Dengan savepoint, galat hanya membatalkan pembacaan itu dan transaksi induk tetap sehat.
 *  2. Bila pembacaan gagal, dipakai frasa BAWAAN (D-61) — bukan "tanpa deteksi" — agar pelanggan yang menulis "stop" tetap terlindungi pada jalur galat.
 *     Paling buruk, frasa tambahan hasil pengaturan admin tidak terdeteksi pada pesan itu; frasa bawaan D-61 tetap terdeteksi.
 * Hanya bagian yang AMAN dipulihkan ini yang dibungkus try/catch. Penulisan (`recordCustomerOptOut`, `cancelFollowUps`) sengaja TIDAK dibungkus: kegagalannya
 * harus menggagalkan transaksi ingest (event masuk disimpan durable dan diproses ulang), karena menelannya berarti opt-out/pembatalan hilang diam-diam.
 */
async function optOutPhrasesFor(tx: Executor): Promise<readonly string[]> {
  try {
    return await tx.transaction(async (sp) => (await getFollowUpSettings(sp)).optOutPhrases);
  } catch (e) {
    console.error(`[follow-up] pengaturan opt-out tidak terbaca, memakai frasa bawaan: ${safeErrorLabel(e)}`); // tanpa pesan/isi chat
    return DEFAULT_SETTINGS.optOutPhrases;
  }
}

/**
 * Pesan pelanggan LANGSUNG yang baru disisipkan (atau diklasifikasi ulang dari history) pada percakapan itu — dipanggil `ingest.ts` DI DALAM transaksi ingest,
 * SESUDAH percakapan tersentuh (baris terkunci), dan HANYA untuk pesan pelanggan nyata (bukan history, bukan echo, bukan pemberitahuan platform, bukan duplikat).
 * Jalur ini sengaja TIDAK lewat outbox/`onCustomerMessage`: outbox tidak dipancarkan untuk pesan yang lebih tua dari 10 menit, padahal pelanggan yang membalas
 * terlambat tetap harus menghentikan follow-up (ADR-0046 §6).
 *
 *  • Flag `follow_up` MATI ⇒ hanya `cancelFollowUps` (satu UPDATE berindeks yang tidak mengenai baris) + satu pembacaan flag: tidak ada pembacaan pengaturan, tidak ada deteksi,
 *    tidak ada penulisan — perilaku Tahap 1–5 identik (prompt Tahap 6 §15 "Regresi"). Permintaan berhenti yang datang SEBELUM flag menyala tetap dihormati: `schedule.ts`
 *    memindai pesan teks pelanggan terdahulu pada percakapan itu saat jadwal akan dibuat (ADR-0047 §3).
 *  • Flag menyala dan teks cocok dengan frasa opt-out (D-61: seluruh pesan, bukan substring) ⇒ catat opt-out pelanggan, lalu batalkan jadwal dengan alasan `opt_out`.
 *    Opt-out TIDAK mematikan AI dan TIDAK mengirim pesan konfirmasi (D-61).
 *  • Selain itu (teks biasa, gambar, dokumen, reaksi, stiker, jenis lain) ⇒ batalkan dengan alasan `pelanggan_membalas`. Periode diam baru dihitung dari balasan
 *    AI berikutnya; jadwal yang sudah batal tidak pernah dihidupkan lagi.
 * Tanpa jadwal aktif, `cancelFollowUps` hanyalah satu UPDATE berindeks yang tidak mengenai baris (tanpa audit); pengaturan hanya dibaca untuk pesan teks tidak kosong.
 * Isi pesan tidak pernah ditulis ke audit/log oleh fungsi ini (hanya frasa dari DAFTAR pengaturan yang tercatat oleh `recordCustomerOptOut`).
 */
export async function onCustomerMessageIngested(tx: Executor, a: CustomerMessageIngestedArgs): Promise<void> {
  const now = a.now ?? new Date();
  let phrase: string | null = null;
  // Pembacaan flag langsung pada `tx` (tanpa try/catch: SELECT sederhana; galat berarti DB bermasalah dan ingest memang harus diulang) — sama maknanya dengan `isFeatureEnabled("follow_up")`.
  const [flag] = await tx.select({ enabled: featureFlagOverrides.enabled }).from(featureFlagOverrides).where(eq(featureFlagOverrides.key, "follow_up"));
  if (flag?.enabled === true && a.type === "text" && a.body !== null && a.body.trim().length > 0) {
    const phrases = await optOutPhrasesFor(tx); // sebelum penulisan apa pun
    try {
      phrase = detectOptOutPhrase(a.body, phrases); // murni (tanpa SQL): aman dibungkus try/catch
    } catch (e) {
      console.error(`[follow-up] deteksi opt-out dilewati: ${safeErrorLabel(e)}`); // jadwal tetap dibatalkan di bawah (pelanggan_membalas)
      phrase = null;
    }
  }
  if (phrase !== null) {
    await recordCustomerOptOut(tx, { conversationId: a.conversationId, messageId: a.messageId, phrase, now });
    await cancelFollowUps(tx, a.conversationId, "opt_out", { now });
    return;
  }
  await cancelFollowUps(tx, a.conversationId, "pelanggan_membalas", { now });
}
