/**
 * Pemetaan keputusan aplikasi (`decideReply`) → kolom lembar uji `Jawaban_model`, `Aksi_model`, `Tag_model` (Tahap 4 butir 14). Murni: tidak mengimpor modul keputusan (bentuk struktural),
 * tidak membaca kunci, tidak menilai benar/salah — hanya MENCATAT apa yang diputuskan agar auditor dapat menilainya terhadap kunci di luar repository (D-33).
 *
 * Kosakata `Aksi_model` (tetap; auditor memetakan ke kunci): JAWAB · JAWAB+TAUTAN · JAWAB+BRIEF · JAWAB+BRIEF+TAUTAN · ESKALASI (model memilih eskalasi; Tag = kode alasan) ·
 * TAHAN_SISTEM (model menjawab tetapi penjaga/sistem menahan ⇒ eskalasi ke admin, AGENTS §8; Tag = kode penyebab; galat provider/jaringan TIDAK dipetakan: runner tidak menyimpannya) · BATAS_BIAYA (tidak dijalankan).
 */
export type DecisionLike =
  | { kind: "jawab"; text: string; link: unknown | null; brief: unknown | null }
  | { kind: "tahan"; reason: string }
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
  if (m) return { jawaban: NO_REPLY_MARK, aksi: "ESKALASI", tag: m[1]! };
  return { jawaban: NO_REPLY_MARK, aksi: "TAHAN_SISTEM", tag: d.reason };
}
