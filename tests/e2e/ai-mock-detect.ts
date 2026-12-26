/**
 * Pemeriksaan MURNI atas badan permintaan yang tiba di mock penyedia AI untuk E2E (G4I-11; SIMULASI, bukan OpenRouter/model nyata). Dipisah dari `mock-graph-server.ts` karena berkas itu
 * menjalankan server begitu diimpor; modul ini tanpa efek samping sehingga dapat dikunci tes unit (tests/unit/tahap4-g4i-11-e2e-helpers.test.ts) tanpa Playwright maupun database.
 *
 * Yang dicatat = BUKTI MINIMISASI DATA (AGENTS §8) dari sisi PENERIMA (apa yang benar-benar sampai ke provider), bukan dari sisi pengirim:
 *  - `sawPhone`        : ada deretan 10–15 digit tanpa pemisah di mana pun pada badan permintaan, ATAU nomor BERFORMAT (dengan spasi, titik, tanda hubung, atau kurung; awalan 0, 62, atau +62) pada isi PERCAKAPAN
 *                        (peran selain `system`; digit dinormalisasi: spasi, titik, tanda hubung, dan kurung dibuang). Pesan `system` (instruksi pemilik + Kartu Program) memang tidak disamarkan
 *                        oleh `minimizeRequest` (lihat privacy.ts), sehingga penormalan digit tidak dipakai di sana (angka jadwal/tanggal dapat tampak seperti nomor).
 *  - `sawRedaction`    : isi percakapan memuat penanda `[NOMOR_TELEPON]` = penyamaran benar-benar terjadi sebelum permintaan keluar (bukti bahwa ada nomor yang disamarkan, bukan sekadar tidak ada nomor).
 *  - `sawWaId`         : salah satu wa_id pelanggan uji muncul di mana pun pada badan permintaan (identitas WhatsApp tidak boleh dikirim ke model).
 *  - `sawInternalNote` : penanda catatan internal jadwal muncul di mana pun pada badan permintaan (`internal_note` TIDAK PERNAH boleh dikirim ke model; schema.ts program_batches).
 * Heuristik uji (bukan jaminan): deretan angka sangat panjang pada isi percakapan (mis. harga "Rp1.500.000.000" atau beberapa angka yang hanya dipisah spasi) dapat terbaca sebagai nomor; data uji E2E tidak memuat yang demikian.
 */
export const INTERNAL_NOTE_MARKER = "CATATAN-INTERNAL-RAHASIA";
/** Salinan penanda dari `src/modules/ai-agents/privacy.ts` (PLACEHOLDER.telepon); tes unit mengunci kesamaannya agar mock tidak diam-diam melenceng. */
export const PHONE_PLACEHOLDER = "[NOMOR_TELEPON]";

export type AiRequestBody = { model?: string; messages?: { role: string; content: string }[] };
export type AiRequestInspection = { sawPhone: boolean; sawRedaction: boolean; sawWaId: boolean; sawInternalNote: boolean };

const PLAIN_DIGITS_RE = /\b\d{10,15}\b/;
const PHONE_RUN_RE = /\+?\d[\d\s().-]{7,}\d/g;
/** Tanggal (ISO atau d-m-yyyy) dibuang dari deretan angka sebelum dihitung — sama dengan penyamaran produk (privacy.ts DATE_RE): "2099-01-15 23:59" bukan nomor telepon. */
const DATE_RE = /(?:19|20)\d{2}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])|(?:0?[1-9]|[12]\d|3[01])[-./](?:0?[1-9]|1[0-2])[-./](?:19|20)\d{2}/g;

/** Benar bila teks memuat deretan angka yang BERLAGAK nomor telepon: 10–15 digit setelah tanggal, spasi, titik, tanda hubung, dan kurung dibuang (nomor berformat dengan pemisah ikut terdeteksi). */
export function hasPhoneLike(text: string): boolean {
  return (text.match(PHONE_RUN_RE) ?? []).some((run) => {
    const n = run.replace(DATE_RE, "").replace(/\D/g, "").length;
    return n >= 10 && n <= 15;
  });
}

/** Memeriksa satu permintaan (`raw` = badan mentah; `body` = hasil parse). Tidak menyimpan isi percakapan. */
export function inspectAiRequest(raw: string, body: AiRequestBody, o: { waIds: readonly string[] }): AiRequestInspection {
  const convo = (body.messages ?? []).filter((m) => m.role !== "system" && typeof m.content === "string");
  return {
    sawPhone: PLAIN_DIGITS_RE.test(raw) || convo.some((m) => hasPhoneLike(m.content)),
    sawRedaction: convo.some((m) => m.content.includes(PHONE_PLACEHOLDER)),
    sawWaId: o.waIds.some((id) => id !== "" && raw.includes(id)),
    sawInternalNote: raw.includes(INTERNAL_NOTE_MARKER),
  };
}
