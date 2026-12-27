/**
 * @tahap-6 P108-4 (audit PR #108; ADR-0047 §3b) — tombol balasan cepat template dikenali sebagai permintaan berhenti. Unit MURNI (tanpa DB, tanpa jaringan):
 *  • normalizer: teks tombol (`button.text`, `button_reply.title`, `list_reply.title`) dibaca ke `text`; BUKAN payload/id/description; `type` tetap `unsupported`; jenis lain tetap `text: null`;
 *  • hook: kelayakan deteksi opt-out (`isOptOutCandidate`) — teks, tombol, dan HANYA itu; pencocok dan daftar frasa tidak berubah;
 *  • D-51: klasifikasi AI pesan tombol tetap `lampiran` (tidak pernah dijawab model), apa pun isi `body`;
 *  • struktur statis: ingest meneruskan `rawType`, pemindaian historis memakai daftar yang sama, dua salinan daftar jenis tombol tidak menyimpang.
 *
 * STATUS: Dibuat; terbukti simulasi (payload tiruan) setelah dijalankan. Bentuk payload Meta untuk tombol BELUM diverifikasi pada akun nyata dan belum ada fixture nyata (ASUMSI di
 * `normalize.ts`; ADR-0047 §3b). Data SINTETIS bertanda CONTOH; nomor pelanggan memakai konstanta `1555…` dari helper.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { IGNORED_RAW_TYPES, classifyInbound, lampiranLabel } from "@/modules/automation/inbound-kind";
import { DEFAULT_SETTINGS } from "@/modules/follow-up/constants";
import { OPT_OUT_BUTTON_RAW_TYPES, isOptOutCandidate } from "@/modules/follow-up/hooks";
import { detectOptOutPhrase } from "@/modules/follow-up/optout";
import { QUICK_REPLY_RAW_TYPES, QUICK_REPLY_TEXT_MAX, normalizePayload, type NormalizedEvent } from "@/modules/whatsapp-adapter/normalize";
import { CUSTOMER, envelope, messagesChange } from "../helpers/whatsapp";

const root = path.resolve(import.meta.dirname, "../..");
const read = (rel: string) => readFileSync(path.join(root, rel), "utf8");

/** Satu pesan mentah → fragmen pesan hasil normalisasi (kind `message`). */
function parse(msg: Record<string, unknown>) {
  const evs = normalizePayload(envelope([messagesChange({ messages: [{ from: CUSTOMER, id: "wamid.uji.tombol.1", timestamp: "1766000000", ...msg }] })]));
  expect(evs, "tepat satu event").toHaveLength(1);
  const ev = evs[0] as NormalizedEvent;
  expect(ev.kind, "bukan karantina").toBe("message");
  if (ev.kind !== "message") throw new Error("bukan event pesan");
  expect(ev.eventKey).toBe("msg:wamid.uji.tombol.1");
  return ev.message;
}

describe("@tahap-6 P108-4 normalizer: teks tombol dibaca ke `text`; `type` tetap `unsupported`", () => {
  it("`button` (tombol balasan cepat template): `button.text` dibaca; `payload` TIDAK (dapat berupa pengenal buatan pengembang)", () => {
    const m = parse({ type: "button", button: { payload: "KODE_INTERNAL_STOP_7", text: "Stop" } });
    expect(m).toMatchObject({ type: "unsupported", rawType: "button", text: "Stop", media: null, from: CUSTOMER });
    expect(m.text).not.toBe("KODE_INTERNAL_STOP_7");
  });

  it("payload yang berbunyi 'stop' tetapi teks tombolnya 'Daftar sekarang' ⇒ yang dibaca teks tombol (payload tidak pernah dibaca)", () => {
    expect(parse({ type: "button", button: { payload: "stop", text: "Daftar sekarang" } }).text).toBe("Daftar sekarang");
  });

  it("`interactive` `button_reply`: `title` dibaca; `id` TIDAK", () => {
    const m = parse({ type: "interactive", interactive: { type: "button_reply", button_reply: { id: "tombol-uji-9", title: "Berhenti" } } });
    expect(m).toMatchObject({ type: "unsupported", rawType: "interactive", text: "Berhenti", media: null });
    expect(m.text).not.toBe("tombol-uji-9");
  });

  it("`interactive` `list_reply`: `title` dibaca; `id` dan `description` TIDAK", () => {
    const m = parse({ type: "interactive", interactive: { type: "list_reply", list_reply: { id: "baris-uji-3", title: "Stop", description: "Hentikan semua pesan dari kami (CONTOH)" } } });
    expect(m).toMatchObject({ type: "unsupported", rawType: "interactive", text: "Stop" });
    expect(JSON.stringify(m)).not.toContain("Hentikan semua pesan");
    expect(JSON.stringify(m)).not.toContain("baris-uji-3");
  });

  it("judul dibaca dari objek `button_reply`/`list_reply` yang ada walau `interactive.type` hilang atau tak dikenal (gagal-aman: yang buruk adalah GAGAL mengenali permintaan berhenti)", () => {
    expect(parse({ type: "interactive", interactive: { button_reply: { id: "x", title: "Stop" } } }).text).toBe("Stop");
    expect(parse({ type: "interactive", interactive: { type: "tipe_baru", list_reply: { id: "x", title: "Berhenti" } } }).text).toBe("Berhenti");
  });

  it("teks di-trim dan dipangkas ke 200 karakter (bukan unit UTF-16: emoji tidak terpotong); batas = konstanta bersama", () => {
    expect(QUICK_REPLY_TEXT_MAX).toBe(200);
    expect(parse({ type: "button", button: { payload: "p", text: "  \n Stop \t " } }).text).toBe("Stop");
    const long = parse({ type: "button", button: { payload: "p", text: "a".repeat(250) } }).text as string;
    expect(long).toHaveLength(200);
    const emoji150 = parse({ type: "button", button: { payload: "p", text: "😀".repeat(150) } }).text as string;
    expect(Array.from(emoji150)).toHaveLength(150); // 150 karakter < 200 ⇒ utuh walau 300 unit UTF-16
    expect(emoji150).toHaveLength(300);
    const emoji250 = parse({ type: "button", button: { payload: "p", text: "😀".repeat(250) } }).text as string;
    expect(Array.from(emoji250)).toHaveLength(200);
    expect(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(emoji250), "tidak ada pasangan pengganti yang terpotong").toBe(false);
  });

  it("tombol tanpa teks ⇒ `text: null` (tetap `unsupported`): tanpa objek tombol, teks kosong/spasi, hanya payload, interaktif tanpa judul (mis. `nfm_reply`)", () => {
    const cases: [string, Record<string, unknown>][] = [
      ["button tanpa objek", { type: "button" }],
      ["button hanya payload", { type: "button", button: { payload: "STOP" } }],
      ["button teks kosong", { type: "button", button: { payload: "STOP", text: "" } }],
      ["button teks spasi", { type: "button", button: { payload: "STOP", text: "   \n " } }],
      ["interactive tanpa objek", { type: "interactive" }],
      ["button_reply tanpa judul", { type: "interactive", interactive: { type: "button_reply", button_reply: { id: "STOP" } } }],
      ["list_reply hanya description", { type: "interactive", interactive: { type: "list_reply", list_reply: { id: "r", description: "Stop" } } }],
      ["nfm_reply (formulir) tanpa judul", { type: "interactive", interactive: { type: "nfm_reply", nfm_reply: { name: "flow", body: "Stop", response_json: "{}" } } }],
    ];
    for (const [label, msg] of cases) expect(parse(msg), label).toMatchObject({ type: "unsupported", text: null });
  });

  it("tombol: `rawType` huruf besar tetap dikenali tetapi `rawType` yang tersimpan apa adanya dari Meta", () => {
    const m = parse({ type: "BUTTON", button: { payload: "p", text: "Stop" } });
    expect(m).toMatchObject({ type: "unsupported", rawType: "BUTTON", text: "Stop" });
  });

  it("jenis lain TIDAK berubah: reaksi, stiker, system (pemberitahuan platform), suara, lokasi, kontak ⇒ `unsupported` dengan `text: null`, walau memuat kolom teks", () => {
    const cases: [string, Record<string, unknown>][] = [
      ["reaction", { type: "reaction", reaction: { message_id: "wamid.uji.rujukan", emoji: "👍" } }],
      ["sticker", { type: "sticker", sticker: { id: "stiker.uji.1", mime_type: "image/webp", animated: false } }],
      ["system", { type: "system", system: { body: "Pengguna mengganti nomor (CONTOH)", type: "user_changed_number" } }],
      ["request_welcome", { type: "request_welcome" }],
      ["audio", { type: "audio", audio: { id: "aud.uji.1", mime_type: "audio/ogg", voice: true } }],
      ["location", { type: "location", location: { latitude: -6.2, longitude: 106.8, name: "Tempat Contoh" } }],
      ["contacts", { type: "contacts", contacts: [{ name: { formatted_name: "Kontak Uji" } }] }],
      ["order", { type: "order", order: { catalog_id: "k1", text: "Stop" } }],
    ];
    for (const [label, msg] of cases) expect(parse(msg), label).toMatchObject({ type: "unsupported", rawType: msg.type as string, text: null, media: null });
  });

  it("jenis yang sudah dibaca tetap: teks ⇒ `text`, gambar bercaption ⇒ `image` dengan caption pada media (bukan `text`)", () => {
    expect(parse({ type: "text", text: { body: "Halo (CONTOH)" } })).toMatchObject({ type: "text", rawType: "text", text: "Halo (CONTOH)" });
    expect(parse({ type: "image", image: { id: "media.uji.1", mime_type: "image/jpeg", caption: "Foto (CONTOH)" } })).toMatchObject({ type: "image", text: null, media: { id: "media.uji.1", caption: "Foto (CONTOH)" } });
  });

  it("daftar jenis tombol di normalizer = salinan di hook follow-up (hook dilarang mengimpor whatsapp-adapter, jadi dua salinan dijaga satu tes ini)", () => {
    expect([...QUICK_REPLY_RAW_TYPES]).toEqual(["button", "interactive"]);
    expect([...OPT_OUT_BUTTON_RAW_TYPES]).toEqual([...QUICK_REPLY_RAW_TYPES]);
    const labels = read("src/modules/labels/auto.ts");
    expect(labels, "salinan ketiga (label otomatis) juga sama").toMatch(/QUICK_REPLY_RAW_TYPES: readonly string\[\] = \["button", "interactive"\]/);
  });
});

describe("@tahap-6 P108-4 hook: kelayakan deteksi opt-out (`isOptOutCandidate`) dan pencocokan teks tombol dengan daftar frasa bawaan", () => {
  it("teks biasa ⇒ layak; tombol (type `unsupported` + raw_type `button`/`interactive`, huruf besar/kecil diabaikan) ⇒ layak", () => {
    expect(isOptOutCandidate({ type: "text" })).toBe(true);
    expect(isOptOutCandidate({ type: "text", rawType: null })).toBe(true);
    for (const rawType of ["button", "interactive", "BUTTON", "Interactive"]) expect(isOptOutCandidate({ type: "unsupported", rawType }), rawType).toBe(true);
  });

  it("jenis lain TIDAK layak (perilaku Tahap 1–5 identik): gambar, dokumen, reaksi, stiker, system, request_welcome, suara, lokasi; unsupported tanpa raw_type; type tombol yang tidak konsisten", () => {
    expect(isOptOutCandidate({ type: "image", rawType: "image" })).toBe(false);
    expect(isOptOutCandidate({ type: "document", rawType: "document" })).toBe(false);
    for (const rawType of ["reaction", "sticker", "system", "request_welcome", "audio", "video", "location", "contacts", "order", "unknown"]) expect(isOptOutCandidate({ type: "unsupported", rawType }), rawType).toBe(false);
    expect(isOptOutCandidate({ type: "unsupported" })).toBe(false);
    expect(isOptOutCandidate({ type: "unsupported", rawType: null })).toBe(false);
    expect(isOptOutCandidate({ type: "image", rawType: "button" }), "gambar bukan tombol walau raw_type menyebut tombol").toBe(false);
    expect(isOptOutCandidate({ type: "document", rawType: "interactive" })).toBe(false);
  });

  it("pencocok dan daftar bawaan tidak berubah: teks tombol 'Stop'/'Berhenti' ⇒ opt-out; tombol lain milik template ('Daftar sekarang', 'Lihat jadwal', 'Ya', 'Oke') ⇒ BUKAN opt-out", () => {
    const phrases = DEFAULT_SETTINGS.optOutPhrases;
    expect(detectOptOutPhrase("Stop", phrases)).toBe("stop");
    expect(detectOptOutPhrase("Berhenti", phrases)).toBe("berhenti");
    expect(detectOptOutPhrase("STOP!", phrases)).toBe("stop");
    for (const t of ["Daftar sekarang", "Lihat jadwal", "Ya", "Oke", "Saya tertarik", "Tanya admin", "Bus stop"]) expect(detectOptOutPhrase(t, phrases), t).toBeNull();
  });
});

describe("@tahap-6 P108-4 regresi D-51: pesan tombol TETAP lampiran (tidak pernah dijawab model; klasifikasi tidak berubah walau `body` kini berisi teks tombol)", () => {
  it("classifyInbound: button/interactive dengan body terisi ⇒ 'lampiran' (sama dengan sebelum perbaikan saat body null); huruf besar juga", () => {
    for (const body of ["Stop", "Berhenti", "Daftar sekarang", null, ""]) {
      expect(classifyInbound({ type: "unsupported", rawType: "button", body }), `button ${JSON.stringify(body)}`).toBe("lampiran");
      expect(classifyInbound({ type: "unsupported", rawType: "interactive", body }), `interactive ${JSON.stringify(body)}`).toBe("lampiran");
    }
    expect(classifyInbound({ type: "unsupported", rawType: "BUTTON", body: "Stop" })).toBe("lampiran");
  });

  it("tombol bukan jenis yang diabaikan AI (reaksi/stiker/pemberitahuan platform), dan label jenisnya tetap 'jenis lain'", () => {
    expect([...IGNORED_RAW_TYPES]).toEqual(["reaction", "sticker", "system", "request_welcome"]);
    expect(lampiranLabel({ type: "unsupported", rawType: "button" })).toBe("jenis lain");
    expect(lampiranLabel({ type: "unsupported", rawType: "interactive" })).toBe("jenis lain");
  });

  it("pesan teks tetap 'teks' hanya bila `type` teks: body tombol tidak pernah dijadikan teks yang dijawab model", () => {
    expect(classifyInbound({ type: "text", rawType: "text", body: "Stop" })).toBe("teks");
    expect(classifyInbound({ type: "unsupported", rawType: "button", body: "Stop" })).not.toBe("teks");
  });
});

describe("@tahap-6 P108-4 struktur (statis): ingest meneruskan raw_type; pemindaian historis memakai daftar yang sama; tidak ada perubahan UI/klasifikasi", () => {
  it("ingest.ts: SATU pemanggil `onCustomerMessageIngested` dan ia meneruskan `rawType: m.rawType` (jalur langsung dan klasifikasi ulang history→langsung lewat pemanggilan yang sama)", () => {
    const code = read("src/modules/conversations-messages/ingest.ts");
    expect((code.match(/onCustomerMessageIngested\(tx, \{/g) ?? []).length, "tepat satu pemanggil").toBe(1);
    expect(code).toMatch(/onCustomerMessageIngested\(tx, \{[^}]*\brawType: m\.rawType\b[^}]*\}\)/);
  });

  it("classify() di ingest TIDAK berubah: tombol tetap `unsupported` (tidak ada cabang button/interactive di klasifikasi pesan masuk)", () => {
    const code = read("src/modules/conversations-messages/ingest.ts");
    const fn = code.slice(code.indexOf("function classify("), code.indexOf("type InsertArgs"));
    expect(fn).not.toMatch(/button|interactive/i);
    expect(fn).toMatch(/return \{ type: "unsupported", downloadable: false \}/);
  });

  it("hooks.ts memakai `isOptOutCandidate` pada kondisi deteksi (bukan lagi `a.type === \"text\"` saja); schedule.ts memindai teks DAN tombol dengan `OPT_OUT_BUTTON_RAW_TYPES`", () => {
    const hooks = read("src/modules/follow-up/hooks.ts");
    expect(hooks).toMatch(/flag\?\.enabled === true && isOptOutCandidate\(a\) && a\.body !== null/);
    expect(hooks).not.toMatch(/flag\?\.enabled === true && a\.type === "text"/);
    const sched = read("src/modules/follow-up/schedule.ts");
    expect(sched).toMatch(/OPT_OUT_BUTTON_RAW_TYPES/);
    expect(sched).toMatch(/eq\(messages\.type, "unsupported"\)/);
    expect(sched).toMatch(/eq\(messages\.type, "text"\)/);
  });

  it("normalizer: cabang tombol hanya mengisi `text`; `type` tidak pernah diubah dari 'unsupported' di cabang itu", () => {
    const code = read("src/modules/whatsapp-adapter/normalize.ts");
    const start = code.indexOf("QUICK_REPLY_RAW_TYPES as readonly string[]).includes(rawLower)");
    expect(start, "cabang tombol ada").toBeGreaterThan(0);
    const branch = code.slice(start, code.indexOf("} else if (rawType === \"image\"", start));
    expect(branch).toMatch(/text = quickReplyText\(/);
    expect(branch).not.toMatch(/\btype\s*=/);
  });
});
