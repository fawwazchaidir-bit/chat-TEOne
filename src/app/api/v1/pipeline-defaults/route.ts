import { apiFull } from "@/lib/http";
import { ensureDefaultPipelines } from "@/modules/pipelines";

/** Membuat tiga pipeline default D-11 (ASUMSI) yang belum ada. Idempoten; tindakan eksplisit pengguna dengan `pipeline.manage`. */
export const POST = apiFull(async ({ ctx }) => ensureDefaultPipelines(ctx));
