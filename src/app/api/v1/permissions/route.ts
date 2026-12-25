import { apiFull } from "@/lib/http";
import { permissionsForUi } from "@/modules/roles-permissions/feature-state";

/** Daftar izin. Izin yang fiturnya dibungkus feature flag membawa `feature` + `featureEnabled` (dihitung server saat ini); field lama tidak berubah. */
export const GET = apiFull(async () => ({ items: await permissionsForUi() }));
