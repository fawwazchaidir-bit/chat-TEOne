/**
 * Penggolongan pesan pelanggan untuk jawaban AI (D-51; G4I-02; ADR-0038). SATU sumber kebenaran, dipakai di tiga tempat agar tidak pernah berbeda pendapat:
 *   • pembuatan job (`createAiReplyJob`): reaksi/stiker/teks kosong tidak membuat job;
 *   • pemeriksaan "ada pesan lebih baru" (sebelum model dan di titik komit): hanya pesan yang BISA dijawab yang menggantikan job;
 *   • penentuan keluaran: teks → model boleh menjawab; lampiran → KODE meneruskan ke tim (alasan `lampiran`), model tidak dipanggil.
 * Hanya MEMBACA kolom pesan; tidak ada efek.
 */
import { sql } from "drizzle-orm";
import { messages } from "@/db/schema";

/** `raw_type` WhatsApp yang tidak pernah dijawab dan tidak pernah membuat job (D-51 butir 1). */
export const IGNORED_RAW_TYPES = ["reaction", "sticker"] as const;

export type InboundKind =
  /** teks berisi: model boleh menjawab */
  | "teks"
  /** reaksi, stiker, atau teks kosong: tidak membuat job, tidak menggantikan job, tidak dijawab */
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
 * Predikat SQL setara `classifyInbound(...) !== "abaikan"` untuk pesan PELANGGAN yang layak diproses (bukan history). Memakai tabel `messages` apa adanya
 * (tanpa alias); untuk subquery berlapis, pakai di dalam `FROM messages` yang sama dengan kolom yang dirujuk.
 */
export const answerableCustomerMessage = sql`(${messages.direction} = 'masuk' AND ${messages.source} = 'pelanggan' AND ${messages.isHistory} = false
  AND COALESCE(lower(${messages.rawType}), '') NOT IN ('reaction', 'sticker')
  AND (${messages.type} <> 'text' OR length(btrim(COALESCE(${messages.body}, ''))) > 0))`;
