import { isFeatureEnabled, type FeatureKey } from "@/modules/feature-flags";
import { PERMISSIONS, type PermissionMeta } from "./registry";

/**
 * Izin + keadaan feature flag-nya, untuk UI peran/izin (G5-06). Hanya izin yang punya metadata `feature` mendapat field `featureEnabled`; izin lain tidak berubah bentuk.
 * `featureEnabled: false` ⇒ UI menandai "Fitur belum menyala". Ini hanya PENANDA: izin tetap dapat diberikan dan ditolak, dan penegakan server tidak berubah (API fiturnya tetap menjawab 404 selama flag mati;
 * halaman fitur menampilkan keterangan "Fitur ini mati" dan inbox menampilkan data kosong — bukan 404).
 */
export type PermissionUi = PermissionMeta & { featureEnabled?: boolean };

/**
 * Murni (tanpa database): menempelkan keadaan flag pada izin. Flag yang tidak ada di `enabledByFeature` dianggap MATI — sama dengan `isFeatureEnabled` yang gagal-tertutup
 * (kunci tak dikenal atau database tak terbaca ⇒ mati), sehingga penanda tidak pernah menyatakan fitur "menyala" tanpa bukti.
 */
export function withFeatureState(perms: readonly PermissionMeta[], enabledByFeature: ReadonlyMap<string, boolean>): PermissionUi[] {
  return perms.map((p) => (p.feature ? { ...p, featureEnabled: enabledByFeature.get(p.feature) === true } : { ...p }));
}

/** Daftar izin untuk UI/API: nilai flag dibaca dari SERVER pada saat ini (bukan salinan di klien). Satu pembacaan per flag yang dipakai registri. */
export async function permissionsForUi(): Promise<PermissionUi[]> {
  const features = [...new Set((PERMISSIONS as readonly PermissionMeta[]).flatMap((p) => (p.feature ? [p.feature] : [])))];
  const state = new Map<string, boolean>(await Promise.all(features.map(async (f: FeatureKey) => [f, await isFeatureEnabled(f)] as const)));
  return withFeatureState(PERMISSIONS, state);
}
