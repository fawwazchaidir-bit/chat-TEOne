/**
 * Penggolongan pesan pelanggan untuk jawaban AI (D-51; G4I-02; ADR-0038). `classifyInbound` = SATU sumber kebenaran, dipakai di tiga tempat agar tidak pernah berbeda pendapat:
 *   • pembuatan job (`createAiReplyJob`): reaksi/stiker/teks kosong tidak membuat job;
 *   • pemeriksaan "ada pesan lebih baru" (sebelum model dan di titik komit): hanya pesan yang BISA dijawab yang menggantikan job;
 *   • penentuan keluaran: teks → model boleh menjawab; lampiran → KODE meneruskan ke tim (alasan `lampiran`), model tidak dipanggil.
 * Hanya MEMBACA kolom pesan; tidak ada efek.
 */
import { sql } from "drizzle-orm";
import { messages } from "@/db/schema";
import { PLATFORM_NOTICE_RAW_TYPES } from "@/modules/whatsapp-adapter";

/**
 * `raw_type` WhatsApp yang tidak pernah dijawab dan tidak pernah membuat job: reaksi/stiker (D-51 butir 1) dan pemberitahuan platform `system`/`request_welcome`
 * (D-57, revisi D-51: diabaikan AI — tanpa job, tanpa balasan, status AI tetap; BUKAN lampiran). Daftar pemberitahuan platform berasal dari `whatsapp-adapter`.
 */
export const IGNORED_RAW_TYPES = ["reaction", "sticker", ...PLATFORM_NOTICE_RAW_TYPES] as const;

/** D-57: pemberitahuan platform (bukan reaksi/stiker) — dipakai untuk alasan yang jelas di `createAiReplyJob`. */
export function isPlatformNoticeShape(m: Pick<InboundShape, "rawType">): boolean {
  return (PLATFORM_NOTICE_RAW_TYPES as readonly string[]).includes((m.rawType ?? "").toLowerCase());
}

export type InboundKind =
  /** teks berisi: model boleh menjawab */
  | "teks"
  /** reaksi, stiker, pemberitahuan platform (`system`, `request_welcome`; D-57), atau teks kosong: tidak membuat job, tidak menggantikan job, tidak dijawab */
  | "abaikan"
  /** gambar, dokumen, video, suara, lokasi, kontak, atau jenis yang belum didukung: diteruskan ke tim oleh kode (D-51 butir 2) */
  | "lampiran";

export type InboundShape = { type: string; rawType: string | null; body?: string | null };

export function classifyInbound(m: InboundShape): InboundKind {
  const raw = (m.rawType ?? "").toLowerCase();
  if ((IGNORED_RAW_TYPES as readonly string[]).includes(raw)) return "abaikan";
  if (m.type === "text") return (m.body ?? "").trim().length > 0 ? "teks" : "abaikan";
  return "lampiran";
}

/** Nama jenis kiriman untuk ringkasan eskalasi (tanpa isi, tanpa nama berkas). */
export function lampiranLabel(m: Pick<InboundShape, "type" | "rawType">): string {
  const raw = (m.rawType ?? "").toLowerCase();
  if (raw === "image" || m.type === "image") return "foto";
  if (raw === "document" || m.type === "document") return "dokumen";
  if (raw === "audio" || raw === "voice") return "pesan suara";
  if (raw === "video") return "video";
  if (raw === "location") return "lokasi";
  if (raw === "contacts") return "kontak";
  return "jenis lain";
}

/**
 * PRASARING SQL untuk pesan PELANGGAN yang mungkin bisa dijawab (bukan history; bukan reaksi/stiker/pemberitahuan platform — daftar = `IGNORED_RAW_TYPES`; bukan teks kosong-murni). Sengaja SUPERSET dari `classifyInbound(...) !== "abaikan"`:
 * `btrim` PostgreSQL hanya memangkas spasi U+0020 sedangkan `String.trim()` JS juga memangkas \n, \t, NBSP, dst., sehingga penentu AKHIR selalu `classifyInbound` di TS (pemanggil menyaring
 * barisnya). Predikat ini tidak pernah membuang baris yang sah, hanya mempersempit kandidat. Memakai tabel `messages` apa adanya (tanpa alias).
 */
export const answerableCustomerMessage = sql`(${messages.direction} = 'masuk' AND ${messages.source} = 'pelanggan' AND ${messages.isHistory} = false
  AND COALESCE(lower(${messages.rawType}), '') NOT IN ('reaction', 'sticker', 'system', 'request_welcome')
  AND (${messages.type} <> 'text' OR COALESCE(${messages.body}, '') <> ''))`;
