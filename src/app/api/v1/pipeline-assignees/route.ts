import { apiFull } from "@/lib/http";
import { listAssignableUsers } from "@/modules/pipelines";

export const GET = apiFull(async ({ ctx }) => listAssignableUsers(ctx));
