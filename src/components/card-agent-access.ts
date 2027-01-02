/**
 * Logika murni kontrol "kartu mengizinkan agent" di halaman Kartu Program (ADR-0053). TANPA React dan tanpa impor server (aman untuk bundel klien, mudah diuji unit).
 *
 * `PUT /api/v1/program-cards/[id]/agents` MENGGANTI SELURUH daftar agent yang diizinkan. Bila layar mengirim hanya agent yang tampil + dicentang, izin agent yang tidak tampil
 * (mis. tidak dimuat) atau yang ditambah orang lain sejak halaman dibuka akan terhapus diam-diam. Karena itu layar menyimpan DIFF terhadap keadaan server TERBARU.
 */

export type AgentIdsInput = {
  /** Izin yang diketahui layar saat detail dibuka/dimuat ulang (dasar perbandingan). */
  readonly loaded: readonly string[];
  /** Agent yang dicentang sekarang di layar. */
  readonly checked: readonly string[];
  /** Izin di server SAAT menyimpan (dibaca segar tepat sebelum PUT). */
  readonly current: readonly string[];
  /** Agent yang TAMPIL di daftar layar (hanya ini yang dapat dicabut oleh pengguna). */
  readonly shown: readonly string[];
};

/**
 * Daftar `agentIds` yang dikirim ke PUT: (current ∪ added) \ removed, tanpa duplikat, urutan stabil (urutan current lalu added).
 *  • removed = (loaded ∩ shown) \ checked  — hanya agent yang TAMPIL, semula diizinkan, lalu dicentang-lepas;
 *  • added   = checked \ loaded            — hanya yang baru dicentang pengguna ini.
 * ID yang tidak tampil TIDAK PERNAH dihapus. Izin yang ditambah orang lain sejak `loaded` dipertahankan; pencabutan oleh orang lain tidak dihidupkan kembali. Fungsi murni.
 */
export function agentIdsToSave(i: AgentIdsInput): string[] {
  const loaded = new Set(i.loaded);
  const checked = new Set(i.checked);
  const shown = new Set(i.shown);
  const removed = new Set([...loaded].filter((id) => shown.has(id) && !checked.has(id)));
  const added = [...checked].filter((id) => !loaded.has(id));
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of [...i.current, ...added]) {
    if (removed.has(id) || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

export type AllowedAgentsKind = "arsip" | "nol" | "ada" | "semua_nonaktif";

/**
 * Teks kolom "Agent diizinkan" di daftar kartu. Nol izin (dan semua izin pada agent nonaktif) diberi penanda jelas bahwa kartu itu tidak dipakai AI: syarat sisi kartu
 * belum terpenuhi (`loadAgentRuntime` hanya memakai kartu yang mengizinkan agent aktif). Teks menyatakan SYARAT, bukan bukti bahwa AI menjawab.
 */
export function allowedAgentsLabel(a: { total: number; active: number }, archived: boolean): { kind: AllowedAgentsKind; text: string } {
  if (archived) return { kind: "arsip", text: "—" };
  if (a.total <= 0) return { kind: "nol", text: "Belum mengizinkan agent mana pun, jadi tidak dipakai AI" };
  if (a.active <= 0) return { kind: "semua_nonaktif", text: `${a.total} agent, semuanya nonaktif, jadi tidak dipakai AI` };
  const nonaktif = a.total - a.active;
  return { kind: "ada", text: `${a.total} agent${nonaktif > 0 ? ` (${nonaktif} nonaktif)` : ""}` };
}
