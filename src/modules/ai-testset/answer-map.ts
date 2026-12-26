/**
 * Pemetaan keputusan aplikasi (`decideReply`) → kolom lembar uji `Jawaban_model`, `Aksi_model`, `Tag_model` (Tahap 4 butir 14). Murni: tidak mengimpor modul keputusan (bentuk struktural),
 * tidak membaca kunci, tidak menilai benar/salah — hanya MENCATAT apa yang diputuskan agar auditor dapat menilainya terhadap kunci di luar repository (D-33).
 *
 * Kosakata `Aksi_model` (tetap; auditor memetakan ke kunci): JAWAB · JAWAB+TAUTAN · JAWAB+BRIEF · JAWAB+BRIEF+TAUTAN · ESKALASI (MODEL memilih eskalasi; Tag = kode alasan; termasuk alasan "lemah" pilihan model yang dinaikkan KODE) ·
 * TAHAN_SISTEM (model menjawab tetapi penjaga/sistem menahan ⇒ eskalasi ke admin, AGENTS §8; Tag = kode penyebab; galat provider/jaringan TIDAK dipetakan: runner tidak menyimpannya) · BATAS_BIAYA (tidak dijalankan).
 * G4I-05 (ADR-0042 §6): bila MODEL memutuskan `jawab` tetapi penanda KODE memaksa eskalasi (`extra.alasanModel === "jawab"`), itu perilaku SISTEM, bukan pilihan model ⇒ TAHAN_SISTEM dengan Tag = alasan menurut kode
 * (mis. `minta_manusia`), supaya perbandingan model (butir 14) tidak menghitung model yang menjawab sebagai model yang mengeskalasi. Catatan: hasil sebelum dan sesudah G4I-05 untuk baris sejenis tidak sebanding.
 */
export type DecisionLike =
  | { kind: "jawab"; text: string; link: unknown | null; brief: unknown | null }
  | { kind: "tahan"; reason: string; /** Metadata keputusan (`alasanModel`, penanda): hanya `alasanModel` yang dibaca di sini. */ extra?: Record<string, unknown> }
  | { kind: "batas_biaya" };

export type MappedAnswer = { jawaban: string; aksi: string; tag: string };

/** Penanda isi sel untuk eskalasi/tahan: tidak ada balasan ke pelanggan (kolom tidak dikosongkan agar tidak terbaca "belum dijawab"). */
export const NO_REPLY_MARK = "[TIDAK ADA BALASAN KE PELANGGAN]";

export function mapDecision(d: DecisionLike): MappedAnswer {
  if (d.kind === "jawab") {
    const aksi = ["JAWAB", d.brief ? "BRIEF" : "", d.link ? "TAUTAN" : ""].filter(Boolean).join("+");
    return { jawaban: d.text, aksi, tag: "" };
  }
  if (d.kind === "batas_biaya") return { jawaban: NO_REPLY_MARK, aksi: "BATAS_BIAYA", tag: "" };
  const m = /^eskalasi_model:(.+)$/.exec(d.reason);
  if (m) return { jawaban: NO_REPLY_MARK, aksi: d.extra?.alasanModel === "jawab" ? "TAHAN_SISTEM" : "ESKALASI", tag: m[1]! };
  return { jawaban: NO_REPLY_MARK, aksi: "TAHAN_SISTEM", tag: d.reason };
}
