/**
 * Keadaan awal editor izin (murni; dipakai `GrantEditor` dan diuji unit).
 *
 * Izin GLOBAL (`channelScoped: false`) hanya sah dengan cakupan "semua channel" (`validateGrants`; mesin izin menolak yang lain). Bila sebuah izin dahulu bercakupan channel lalu
 * dijadikan global (ADR-0027: `ai.simulator`), baris lama "diberikan untuk channel tertentu" tidak pernah memberi akses (default menolak). Editor TIDAK BOLEH memperlihatkannya sebagai
 * "diberikan" karena menyimpan ulang akan memaksanya menjadi "semua channel" = MEMPERLUAS akses diam-diam. Baris lama itu ditampilkan sebagai tidak diberikan (sesuai akses nyata); menyimpan
 * ulang membuangnya. Penolakan (deny) lama tetap ditampilkan: dibaca sebagai penolakan global, yang lebih ketat dan aman.
 */
export type GrantIn = { permission: string; effect?: string; scopeAll: boolean; channelIds: string[] };
export type GrantState = { effect: "none" | "allow" | "deny"; scopeAll: boolean; channelIds: string[] };
type PermLite = { key: string; channelScoped: boolean };

/** Baris yang masih bermakna untuk izin ini (lihat catatan di atas): bukan "diberikan per channel" pada izin yang kini global. */
export const isUsableGrant = (p: PermLite, x: GrantIn) => x.permission === p.key && (p.channelScoped || x.scopeAll || (x.effect ?? "allow") === "deny");

export function initialGrantState(permissions: PermLite[], initial: GrantIn[]): Record<string, GrantState> {
  const s: Record<string, GrantState> = {};
  for (const p of permissions) {
    const usable = (x: GrantIn) => isUsableGrant(p, x);
    const g = initial.find((x) => usable(x) && (x.effect ?? "allow") === "allow") ?? initial.find((x) => usable(x));
    s[p.key] = g ? { effect: (g.effect ?? "allow") as GrantState["effect"], scopeAll: g.scopeAll, channelIds: g.channelIds } : { effect: "none", scopeAll: true, channelIds: [] };
  }
  return s;
}
