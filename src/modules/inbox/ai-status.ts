/**
 * Label status AI percakapan dan asal pesan AI (ADR-0043; AGENTS.md §4 "kejujuran status"). MODUL MURNI (tanpa DB/env) agar dapat dipakai server dan UI klien tanpa
 * menarik kode server. Masukan = BUKTI yang dikumpulkan server (`ai-serving.ts`): flag `ai_answers`, penempatan agent aktif di channel, kesiapan agent, dan keadaan provider.
 * Aturan (AGENTS.md §3.7/§4): tidak ada label "terhubung/aktif/sungguhan" tanpa bukti. Status dari KONFIGURASI saja tidak pernah menyatakan "AI sungguhan": provider
 * OpenRouter resmi hanya dilaporkan sebagai "dikonfigurasi" dan belum tentu pernah berhasil menjawab (tidak ada bukti panggilan sukses ke endpoint asli yang dapat dibaca di sini).
 */

/** Teks tetap Tahap 3 (dipertahankan persis untuk percakapan tanpa agent; tes lama G3 menegaskannya). */
export const AI_LABEL_BELUM_TERHUBUNG = "AI disiapkan — agent belum terhubung";
export const AI_NOTE_BELUM_TERSEDIA = "AI sungguhan belum tersedia (Tahap 4). Pada tahap ini hanya simulasi untuk menguji pengambilalihan dan kill switch.";

export type AiServingState = "belum_tersedia" | "tanpa_agent" | "fitur_mati" | "agent_belum_siap" | "provider_belum_siap" | "agent_tiruan" | "agent_nyata";
export type ProviderMode = "nyata" | "tiruan" | "bukan_asli" | "tidak_siap";
export type AiServingInput = {
  /** Flag `ai_answers` menyala. */
  flagOn: boolean;
  /** Penempatan agent AKTIF (`ended_at IS NULL`) di channel percakapan; null bila tidak ada. */
  placement: { agentName: string; agentActive: boolean; versionNo: number | null } | null;
  provider: { mode: ProviderMode; notReadyReason: string | null };
  /** Nama agent hanya ditampilkan kepada yang berhak mengelola AI pada percakapan itu (dan tidak pernah di daftar). */
  showAgentName: boolean;
};
export type BadgeTone = "ok" | "warn" | "bad" | "sample" | "na" | undefined;
export type AiServing = {
  state: AiServingState;
  /** Bukti server: pipeline jawab terpasang untuk channel ini (flag menyala + agent aktif berversi terbit + provider dapat melayani). BUKAN bukti uji nyata. */
  connected: boolean;
  /** KONFIGURASI menunjuk OpenRouter resmi (endpoint resmi + kunci terisi); selalu false bila tidak terhubung. BUKAN bukti bahwa panggilan ke penyedia pernah berhasil; jangan dipakai untuk menyatakan "AI sungguhan". */
  realConfigured: boolean;
  label: string;
  note: string;
  tone: BadgeTone;
};

const NOT_READY: Record<string, string> = {
  kunci_belum_diisi: "kunci provider AI belum diisi di server",
  mock_dilarang_production: "provider tiruan tidak diizinkan di production",
  endpoint_tidak_diizinkan: "alamat provider AI tidak diizinkan di lingkungan ini",
};

/** Menyimpulkan keadaan layanan AI untuk satu channel. Hanya bermakna untuk percakapan berstatus AI Aktif (pemanggil yang memutuskan). */
export function describeAiServing(i: AiServingInput): AiServing {
  const pl = i.placement;
  const nm = pl && i.showAgentName ? ` «${pl.agentName}»` : "";
  const notConnected = (state: AiServingState, note: string): AiServing => ({ state, connected: false, realConfigured: false, label: AI_LABEL_BELUM_TERHUBUNG, note, tone: "na" });
  if (!pl) {
    return i.flagOn
      ? notConnected("tanpa_agent", "Belum ada agent yang ditempatkan di channel ini, jadi tidak ada AI yang menjawab di sini. Yang dapat berjalan hanya simulasi uji (bila flag ai_simulation menyala).")
      : notConnected("belum_tersedia", AI_NOTE_BELUM_TERSEDIA);
  }
  if (!i.flagOn) return notConnected("fitur_mati", `Agent${nm} sudah ditempatkan di channel ini, tetapi fitur Jawaban AI (flag ai_answers) masih mati, jadi tidak ada jawaban AI yang dikirim. Yang dapat berjalan hanya simulasi uji (bila flag ai_simulation menyala).`);
  if (!pl.agentActive || pl.versionNo === null) return notConnected("agent_belum_siap", `Agent${nm} ditempatkan di channel ini tetapi belum siap (nonaktif atau belum punya versi terbit), jadi tidak ada AI yang menjawab.`);
  if (i.provider.mode === "tidak_siap") return notConnected("provider_belum_siap", `Agent${nm} terpasang, tetapi provider AI belum siap (${NOT_READY[i.provider.notReadyReason ?? ""] ?? "konfigurasi provider belum lengkap"}), jadi AI tidak dapat menjawab.`);
  if (i.provider.mode === "nyata") {
    return { state: "agent_nyata", connected: true, realConfigured: true, label: `AI aktif — agent${nm} terpasang · dikonfigurasi memakai OpenRouter`, tone: undefined,
      note: "Dikonfigurasi memakai provider OpenRouter (endpoint resmi, kunci terisi); belum tentu pernah berhasil menjawab. Keterangan ini dibaca dari konfigurasi server, bukan bukti uji nyata." };
  }
  return { state: "agent_tiruan", connected: true, realConfigured: false, label: `AI aktif — agent${nm} terpasang · provider TIRUAN`, tone: "sample",
    note: i.provider.mode === "tiruan"
      ? "Agent menjawab lewat provider tiruan (tanpa jaringan): BUKAN AI sungguhan; hasil = simulasi."
      : "Agent menjawab lewat endpoint yang bukan OpenRouter resmi (mock server uji): BUKAN AI sungguhan; hasil = simulasi." };
}

/** Bukti untuk spanduk halaman Inbox (`getAiHeaderStatus`). */
export type AiHeaderInput = { flagOn: boolean; readyChannels: number; provider: { mode: ProviderMode; canServe: boolean } };
/** Teks + warna spanduk jawaban AI; null bila flag `ai_answers` mati (halaman memakai teks Tahap 3 sendiri). Sama seperti label percakapan: konfigurasi saja tidak pernah menyatakan "AI sungguhan" atau berwarna "ok". */
export function describeAiHeader(h: AiHeaderInput): { text: string; tone: BadgeTone } | null {
  if (!h.flagOn) return null;
  if (h.readyChannels === 0) return { text: "Jawaban AI menyala, tetapi belum ada agent yang siap di channel mana pun", tone: "na" };
  if (!h.provider.canServe) return { text: `Jawaban AI menyala di ${h.readyChannels} channel, tetapi provider AI belum siap`, tone: "warn" };
  if (h.provider.mode === "nyata") return { text: `Jawaban AI menyala di ${h.readyChannels} channel · dikonfigurasi memakai OpenRouter (belum tentu pernah berhasil menjawab)`, tone: undefined };
  return { text: `Jawaban AI menyala di ${h.readyChannels} channel · provider TIRUAN — bukan AI sungguhan`, tone: "sample" };
}

/** Asal pesan keluar bersumber `ai`, dibuktikan dari baris job/eskalasi/run yang tersimpan (bukan ditebak dari teks). */
export type AiOrigin = {
  /** simulasi = job `ai_sim` (Tahap 3, teks [SIMULASI]); jawaban = job `ai_reply` (pipeline Tahap 4); pengantar_eskalasi = pesan pengantar dari kode saat eskalasi; tidak_tercatat = tidak ada baris yang menautkan. */
  kind: "simulasi" | "jawaban" | "pengantar_eskalasi" | "tidak_tercatat";
  /** Provider yang tercatat pada panggilan model untuk jawaban ini (`ai_runs.provider`); null bila tidak ada panggilan/tercatat. Tidak membuktikan endpoint asli (lihat ADR-0043). */
  provider: "mock" | "openrouter" | null;
};

/** Teks + warna lencana sumber pesan. Sumber `ai` tanpa `origin` (data klien lama) diperlakukan sebagai asal tidak tercatat, bukan "sungguhan". */
export function aiOriginBadge(o: AiOrigin | null | undefined): [string, BadgeTone] {
  switch (o?.kind) {
    case "simulasi": return ["AI (simulasi)", "sample"];
    case "jawaban": return o.provider === "mock" ? ["AI (agent · provider tiruan)", "sample"] : ["AI (agent)", undefined];
    case "pengantar_eskalasi": return ["AI (pesan pengantar eskalasi)", undefined];
    default: return ["AI (asal tidak tercatat)", "na"];
  }
}
